import { NextResponse } from "next/server";
import { z } from "zod";

import { getAdminUser } from "@/lib/admin/guard";
import { HERO_JOB_KEY_PREFIX, HERO_SOURCE_PREFIX, type HeroConvertJob } from "@/lib/hero-video/model";
import { POST_BUCKET } from "@/lib/storage/buckets";
import { hasR2, r2KeyOfPublicUrl } from "@/lib/storage/r2";
import { createAdminClient } from "@/lib/supabase/admin";
import { WORKER_SECRET, WORKER_URL, hasWorker } from "@/lib/worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Admin → Landing → Hero videos: convert an original the browsers can't all play (owner, 2026-12-04, from an iPhone —
 * Photos hands Safari a MOV, usually HEVC). The editor has already uploaded the original under hero-videos/src/.
 *
 * POST { source, backend } — checks the original is one of OUR uploads under that prefix, writes a job row
 *   (`settings` hero_video_job:<id>, no new table) and hands the id to the worker (ffmpeg). Answers the id at once.
 * GET  ?id= — the job's state for the editor's poll (every 3 s while the admin waits); a finished job's row is removed
 *   once it has been read. Nothing is live until the admin presses Save.
 */
const startSchema = z.object({ source: z.string().url().max(2048), backend: z.enum(["r2", "supabase"]) });

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

function ourSource(url: string, backend: "r2" | "supabase"): boolean {
  if (backend === "r2") {
    const key = hasR2 ? r2KeyOfPublicUrl(url) : null;
    return !!key && key.startsWith(HERO_SOURCE_PREFIX);
  }
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const marker = `/storage/v1/object/public/${POST_BUCKET}/${HERO_SOURCE_PREFIX}`;
  return !!base && url.startsWith(base) && url.includes(marker);
}

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return bad("Not authorised.", 403);
  const parsed = startSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return bad("Malformed request.");
  const { source, backend } = parsed.data;
  if (!ourSource(source, backend)) return bad("That upload can't be converted.");
  if (!hasWorker) return bad("The video converter isn't set up on this deployment. Export the video as MP4 (H.264) and upload that.", 503);

  const id = crypto.randomUUID();
  const job: HeroConvertJob = { state: "queued", source, backend, at: new Date().toISOString() };
  const db = createAdminClient();
  const { error } = await db.from("settings").upsert({ key: `${HERO_JOB_KEY_PREFIX}${id}`, value: job }, { onConflict: "key" });
  if (error) return bad("Couldn't start the conversion. Try again.", 500);

  const sent = await fetch(`${WORKER_URL}/api/internal/hero-videos/transcode`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(WORKER_SECRET ? { "x-worker-secret": WORKER_SECRET } : {}) },
    body: JSON.stringify({ jobId: id }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!sent?.ok) {
    await db.from("settings").delete().eq("key", `${HERO_JOB_KEY_PREFIX}${id}`);
    return bad("The video converter didn't answer. Try again in a minute.", 502);
  }
  return NextResponse.json({ ok: true, id });
}

export async function GET(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return bad("Not authorised.", 403);
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!z.string().uuid().safeParse(id).success) return bad("Malformed request.");
  const db = createAdminClient();
  const key = `${HERO_JOB_KEY_PREFIX}${id}`;
  const { data } = await db.from("settings").select("value").eq("key", key).maybeSingle();
  const job = (data?.value ?? null) as HeroConvertJob | null;
  if (!job) return bad("That conversion is no longer known. Upload the video again.", 404);
  if (job.state === "done" || job.state === "failed") await db.from("settings").delete().eq("key", key);
  return NextResponse.json({ ok: true, state: job.state, error: job.error ?? null, result: job.result ?? null });
}
