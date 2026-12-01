import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { cancelTrial } from "@/lib/trial/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/trial/cancel — the signed-in member cancels THEIR OWN trial (the session's user id, never a body field).
 * No conversion charge will be made; Pro stays until the trial end; the trial stays used (no restart). Nothing is
 * scheduled at Paystack during a trial, so there is nothing there to disable.
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  const out = await cancelTrial(user.id);
  if (out.ok) return NextResponse.json({ ok: true, endsAt: out.endsAt, already: out.already });
  const status = out.reason === "unavailable" ? 503 : out.reason === "no_trial" ? 404 : 409;
  return NextResponse.json({ error: out.reason === "converting" ? "Your trial has already ended and its first charge is being processed." : "There's no running trial to cancel.", reason: out.reason }, { status });
}
