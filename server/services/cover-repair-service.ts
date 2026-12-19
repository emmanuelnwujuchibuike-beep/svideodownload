import "server-only";

import { spawn } from "node:child_process";

import { coverKey, CURSOR_KEY, FRAME_TIMES, frameArgs, isBlack, lumaArgs, REPAIR_BATCH } from "@/lib/media/cover-repair";
import { putR2, r2KeyOfPublicUrl } from "@/lib/storage/r2";
import { createAdminClient } from "@/lib/supabase/admin";

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
/** One seek and one picture; a slow network read is given up on, not waited for. */
const STEP_MS = 20_000;

/** Run ffmpeg with fixed arguments; its stdout, or null on any trouble. Never throws. */
function ffmpegOut(args: string[], stdin?: Uint8Array): Promise<Buffer | null> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(FFMPEG, args, { windowsHide: true, stdio: [stdin ? "pipe" : "ignore", "pipe", "ignore"] });
    } catch {
      resolve(null);
      return;
    }
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => child.kill("SIGKILL"), STEP_MS);
    child.stdout?.on("data", (c: Buffer) => chunks.push(c));
    child.on("error", () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const out = Buffer.concat(chunks);
      resolve(code === 0 && out.byteLength > 0 ? out : null);
    });
    if (stdin) {
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(Buffer.from(stdin));
    }
  });
}

async function lumaOf(input: string | Uint8Array): Promise<number | null> {
  const out = typeof input === "string" ? await ffmpegOut(lumaArgs(input)) : await ffmpegOut(lumaArgs("pipe:0"), input);
  return out && out.byteLength >= 1 ? out[0]! : null;
}

export interface CoverRepairResult {
  checked: number;
  black: number;
  repaired: number;
  errors: number;
  done: boolean;
}

/**
 * One run: the next REPAIR_BATCH video posts (oldest first, then each new one as it arrives) have their cover
 * measured; a black one is replaced by a frame from the video that is not black. A post whose video gives no good
 * frame keeps its cover. Idempotent: a repaired cover is no longer black, so a second look changes nothing.
 */
export async function repairBlackCovers(): Promise<CoverRepairResult> {
  const db = createAdminClient();
  const { data: cur } = await db.from("settings").select("value").eq("key", CURSOR_KEY).maybeSingle();
  const after = typeof (cur?.value as { after?: unknown } | null)?.after === "string" ? ((cur!.value as { after: string }).after) : "1970-01-01T00:00:00Z";

  const { data: rows, error } = await db
    .from("posts")
    .select("id, thumbnail_url, media_url, created_at")
    .eq("media_kind", "video")
    .gt("created_at", after)
    .order("created_at", { ascending: true })
    .limit(REPAIR_BATCH);
  if (error) throw error;

  const result: CoverRepairResult = { checked: 0, black: 0, repaired: 0, errors: 0, done: (rows ?? []).length < REPAIR_BATCH };
  let last = after;
  for (const row of rows ?? []) {
    last = row.created_at as string;
    const thumb = row.thumbnail_url as string | null;
    const media = row.media_url as string | null;
    const mediaKey = r2KeyOfPublicUrl(media);
    // only our own files: nothing from outside ever reaches ffmpeg
    if (!thumb || !media || !mediaKey || !r2KeyOfPublicUrl(thumb)) continue;
    result.checked += 1;
    try {
      if (!isBlack(await lumaOf(thumb))) continue;
      result.black += 1;
      for (const t of FRAME_TIMES) {
        const jpeg = await ffmpegOut(frameArgs(media, t));
        if (!jpeg) continue;
        const luma = await lumaOf(jpeg);
        if (luma === null || isBlack(luma)) continue;
        const url = await putR2(coverKey(mediaKey, row.id as string, Date.now()), jpeg, "image/jpeg");
        const { error: upErr } = await db.from("posts").update({ thumbnail_url: url }).eq("id", row.id as string);
        if (upErr) throw upErr;
        result.repaired += 1;
        break;
      }
    } catch (e) {
      result.errors += 1;
      console.warn("[cover-repair] post failed", { id: row.id, error: String(e) });
    }
  }
  if (last !== after) await db.from("settings").upsert({ key: CURSOR_KEY, value: { after: last } }, { onConflict: "key" });
  return result;
}
