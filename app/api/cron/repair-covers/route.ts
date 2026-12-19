import { NextResponse } from "next/server";

import { cronAuthorized } from "@/lib/cron/auth";
import { hasWorker, WORKER_SECRET, WORKER_URL } from "@/lib/worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Hourly: replace black video covers with a real frame (owner 2026-12-19). The work needs ffmpeg, so on the frontend
 * it is handed to the worker (/api/internal/covers); a deployment without a worker runs it in place.
 */
async function run(request: Request) {
  if (!(await cronAuthorized(request))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!hasWorker) {
    const { repairBlackCovers } = await import("@/server/services/cover-repair-service");
    return NextResponse.json(await repairBlackCovers());
  }
  const res = await fetch(`${WORKER_URL}/api/internal/covers`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(WORKER_SECRET ? { "x-worker-secret": WORKER_SECRET } : {}) },
    body: "{}",
    signal: AbortSignal.timeout(280_000),
  }).catch((e: unknown) => ({ ok: false, status: 502, json: async () => ({ error: String(e) }) }) as const);
  const body = await res.json().catch(() => ({}));
  return NextResponse.json(body, { status: res.ok ? 200 : res.status });
}

export const GET = run;
export const POST = run;
