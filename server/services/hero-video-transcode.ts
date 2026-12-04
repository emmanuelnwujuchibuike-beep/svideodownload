import "server-only";

import { execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  HERO_JOB_KEY_PREFIX,
  HERO_SOURCE_PREFIX,
  HERO_VIDEO_MAX_SECONDS,
  HERO_VIDEO_MAX_SECONDS_SLACK,
  HERO_VIDEO_PREFIX,
  type HeroConvertJob,
} from "@/lib/hero-video/model";
import { buildHeroPosterArgs, buildHeroTranscodeArgs, isHdrTransfer } from "@/lib/hero-video/transcode-plan";
import { POST_BUCKET } from "@/lib/storage/buckets";
import { deleteR2, putR2, r2KeyOfPublicUrl } from "@/lib/storage/r2";
import { probeVideo, run } from "@/server/services/ad-video-transcode";

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";
/** 30 s of 4K HEVC at `veryfast` takes a minute or two on the worker; past this the job fails rather than hanging. */
const TRANSCODE_TIMEOUT_MS = 8 * 60 * 1000;

/**
 * WORKER ONLY — convert one hero-video original (an iPhone's MOV/HEVC) to the web delivery copy every browser plays
 * (lib/hero-video/transcode-plan.ts), with a poster cut from the result. Owner, 2026-12-04: uploading from an iPhone
 * failed with "MOV videos … only play in Safari".
 *
 * Everything is read from the job row (`settings` key hero_video_job:<id>, written by the admin route): the original's
 * URL — always one of OUR uploads under hero-videos/src/ — and the store it went to. The result goes to the same store;
 * the original is deleted. The state is written back to the row, which the admin editor polls. Nothing is live until the
 * admin presses Save.
 */
export async function runHeroVideoTranscode(db: SupabaseClient, jobId: string): Promise<HeroConvertJob["state"] | "skipped"> {
  const key = `${HERO_JOB_KEY_PREFIX}${jobId}`;
  const { data } = await db.from("settings").select("value").eq("key", key).maybeSingle();
  const job = (data?.value ?? null) as HeroConvertJob | null;
  if (!job || job.state !== "queued") return "skipped";

  const write = (next: Partial<HeroConvertJob>) => db.from("settings").upsert({ key, value: { ...job, ...next, at: new Date().toISOString() } }, { onConflict: "key" });
  const failWith = async (error: string) => {
    await write({ state: "failed", error });
    return "failed" as const;
  };
  await write({ state: "converting" });

  const sourceKey = keyOf(job.source, job.backend);
  if (!sourceKey || !sourceKey.startsWith(HERO_SOURCE_PREFIX)) return failWith("That upload can't be found.");

  const dir = await mkdtemp(join(tmpdir(), "hero-transcode-"));
  try {
    const res = await fetch(job.source);
    if (!res.ok || !res.body) return failWith("The uploaded video couldn't be read. Upload it again.");
    const input = join(dir, "in");
    const output = join(dir, "out.mp4");
    // streamed to disk — a 200 MB original is never held in memory
    await pipeline(Readable.fromWeb(res.body as unknown as WebReadableStream), createWriteStream(input));

    const before = await probeVideo(input);
    if (!before) return failWith("That file isn't a video ffmpeg can read.");
    if (before.durationSeconds !== null && before.durationSeconds > HERO_VIDEO_MAX_SECONDS + HERO_VIDEO_MAX_SECONDS_SLACK) {
      return failWith(`That video is ${Math.round(before.durationSeconds)} s long — a hero video can be up to ${HERO_VIDEO_MAX_SECONDS} s.`);
    }

    // an iPhone records HDR (HLG) by default: tone-mapped to SDR, or it comes out grey (lib/hero-video/transcode-plan.ts)
    const hdr = isHdrTransfer(await colourTransfer(input));
    try {
      await run(FFMPEG, buildHeroTranscodeArgs(input, output, { hdr }), TRANSCODE_TIMEOUT_MS);
    } catch (e) {
      // an ffmpeg without zimg cannot tone-map: the plain conversion still gives a playable video, never a failed upload
      if (!hdr) throw e;
      console.warn("[hero-videos] HDR tone-map failed, converting without it", e instanceof Error ? e.message.slice(0, 200) : "error");
      await run(FFMPEG, buildHeroTranscodeArgs(input, output), TRANSCODE_TIMEOUT_MS);
    }
    const probe = await probeVideo(output);
    if (!probe?.width || !probe.height) return failWith("The conversion didn't produce a playable video.");

    const posterFile = join(dir, "poster.jpg");
    await run(FFMPEG, buildHeroPosterArgs(output, posterFile, probe.durationSeconds), 30_000);

    const stem = `${HERO_VIDEO_PREFIX}${Date.now()}-${jobId.slice(0, 8)}`;
    const video = await put(db, job.backend, `${stem}-video.mp4`, await readFile(output), "video/mp4");
    const poster = await put(db, job.backend, `${stem}-poster.jpg`, await readFile(posterFile), "image/jpeg");

    await write({
      state: "done",
      result: { video, poster, width: probe.width, height: probe.height, duration: Math.round((probe.durationSeconds ?? 0) * 100) / 100 },
    });
    // the original is no longer needed (best-effort — a leftover costs storage, never the result)
    await remove(db, job.backend, sourceKey).catch(() => undefined);
    return "done";
  } catch (e) {
    console.error("[hero-videos] transcode failed", e instanceof Error ? e.message.slice(0, 300) : "error");
    return failWith("The conversion failed. Try again, or export the video as MP4 (H.264).");
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function keyOf(url: string, backend: "r2" | "supabase"): string | null {
  if (backend === "r2") return r2KeyOfPublicUrl(url);
  const marker = `/storage/v1/object/public/${POST_BUCKET}/`;
  const at = url.indexOf(marker);
  if (at === -1) return null;
  try {
    return decodeURIComponent(url.slice(at + marker.length).split("?")[0]!);
  } catch {
    return null;
  }
}

async function put(db: SupabaseClient, backend: "r2" | "supabase", key: string, bytes: Buffer, contentType: string): Promise<string> {
  if (backend === "r2") return putR2(key, new Uint8Array(bytes), contentType);
  const { error } = await db.storage.from(POST_BUCKET).upload(key, bytes, { contentType, upsert: false, cacheControl: "31536000" });
  if (error) throw new Error(error.message);
  return db.storage.from(POST_BUCKET).getPublicUrl(key).data.publicUrl;
}

async function remove(db: SupabaseClient, backend: "r2" | "supabase", key: string): Promise<void> {
  if (backend === "r2") await deleteR2(key);
  else await db.storage.from(POST_BUCKET).remove([key]);
}

/** The first video stream's colour transfer (e.g. "arib-std-b67" = HLG), or null. */
function colourTransfer(file: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(FFPROBE, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=color_transfer", "-of", "csv=p=0", file], { timeout: 30_000, windowsHide: true }, (err, out) => {
      resolve(err ? null : String(out).trim() || null);
    });
  });
}
