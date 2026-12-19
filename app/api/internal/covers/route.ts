import { NextResponse } from "next/server";

import { WORKER_SECRET } from "@/lib/worker";
import { repairBlackCovers } from "@/server/services/cover-repair-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * POST /api/internal/covers — the worker's half of the black-cover repair (lib/media/cover-repair.ts). It runs here
 * because the worker has ffmpeg; the frontend's /api/cron/repair-covers calls it with the shared worker secret.
 * The same secret rule as every other internal worker route (see /api/internal/ai/finalize).
 */
export async function POST(request: Request) {
  if (WORKER_SECRET && request.headers.get("x-worker-secret") !== WORKER_SECRET) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  try {
    return NextResponse.json({ ok: true, ...(await repairBlackCovers()) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e).slice(0, 200) }, { status: 500 });
  }
}
