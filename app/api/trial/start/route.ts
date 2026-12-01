import { NextResponse } from "next/server";

import { limitRegion } from "@/lib/geo/limit-region";
import { SITE_URL } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";
import { startTrialCheckout } from "@/lib/trial/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/trial/start — the member asks to start the Pro free trial's card check (Phase 4C).
 * Takes NOTHING from the body: who is the session's user, the market is the edge's country, and the amount, currency,
 * fee and duration are the server's pinned configuration. Card only, NGN, no plan code (lib/trial/paystack.ts).
 * Answers { url } (Paystack's own secure page) or { error, reason }. While the trial is closed — everybody except an
 * account on the owner-only pilot allowlist — it answers 403 not_available and calls nothing.
 */
const COPY: Record<string, string> = {
  not_available: "The free trial isn't available on your account.",
  email_required: "Your account needs an email address to verify a card.",
  payments_unavailable: "Card checks aren't available right now. Nothing was charged.",
  disabled: "The free trial isn't available on your account.",
  market: "The free trial isn't available in your country yet.",
  fee_invalid: "The free trial isn't available right now. Nothing was charged.",
  already_used: "This account has already used its free trial.",
  has_plan: "You already have an active plan.",
  open_attempt: "You have a card check in progress. Finish it, or try again in 30 minutes. Nothing was charged twice.",
  already_active: "Your free trial is already active.",
  provider_refused: "Paystack couldn't start the card check. Nothing was charged. Please try again.",
  provider_unknown: "We couldn't confirm the card check started. Nothing was charged twice — try again in a moment.",
  unavailable: "The free trial isn't available right now. Nothing was charged.",
  invalid: "The free trial isn't available right now. Nothing was charged.",
};

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in first.", login: true }, { status: 401 });
  const out = await startTrialCheckout({ id: user.id, email: user.email ?? null }, limitRegion(request.headers).country, SITE_URL || new URL(request.url).origin);
  if (out.ok) return NextResponse.json({ url: out.url });
  return NextResponse.json({ error: COPY[out.reason] ?? COPY.unavailable, reason: out.reason }, { status: out.status });
}
