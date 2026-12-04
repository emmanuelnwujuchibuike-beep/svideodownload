import { NextResponse } from "next/server";
import { z } from "zod";

import { createAdminClient } from "@/lib/supabase/admin";
import { WORKER_SECRET } from "@/lib/worker";
import { runHeroVideoTranscode } from "@/server/services/hero-video-transcode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// worker only (ffmpeg); this hint matters only if Vercel ever ran it, where it would fail anyway
export const maxDuration = 300;

/**
 * POST /api/internal/hero-videos/transcode — WORKER ONLY. Converts one hero-video original (an iPhone's MOV/HEVC) to
 * H.264 MP4 (server/services/hero-video-transcode.ts). The request is ONE job id — the worker reads the original's URL
 * from the job row the admin route wrote, so a caller can neither choose what ffmpeg reads nor re-run a finished job.
 * The same secret posture as /api/internal/ads/transcode. Answers 202 at once; the outcome is written to the job row.
 */
const schema = z.object({ jobId: z.string().uuid() }).strict();

export async function POST(request: Request) {
  if (WORKER_SECRET && request.headers.get("x-worker-secret") !== WORKER_SECRET) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  if (!WORKER_SECRET) console.warn("[hero-videos/transcode] WORKER_SECRET is not set on this worker — the endpoint is UNAUTHENTICATED.");

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });

  const { jobId } = parsed.data;
  void runHeroVideoTranscode(createAdminClient(), jobId)
    .then((state) => console.info("[hero-videos/transcode] done", { jobId, state }))
    .catch((e) => console.error("[hero-videos/transcode] crashed", { jobId, error: e instanceof Error ? e.message.slice(0, 200) : "error" }));
  return NextResponse.json({ ok: true, accepted: true }, { status: 202 });
}
