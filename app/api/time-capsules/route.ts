import { NextResponse } from "next/server";

import { getTimeCapsules, sealTimeCapsule } from "@/lib/social/time-capsules";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/time-capsules — the signed-in user's own capsules, soonest-unlocking
 *  first. Locked ones never carry their `message` (see lib/social/time-capsules). */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const capsules = await getTimeCapsules(user.id);
  return NextResponse.json({ capsules });
}

/** POST /api/time-capsules — seal a new capsule. `unlockAt` must be at least
 *  MIN_SEAL_MS in the future (lib/social/time-capsules.ts sealTimeCapsule, shared with the app). */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const r = await sealTimeCapsule(user.id, body ?? {});
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
}
