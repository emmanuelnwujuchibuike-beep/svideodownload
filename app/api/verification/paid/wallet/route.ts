import { NextResponse } from "next/server";

import { platformOf } from "@/lib/payments/eligibility";
import { trackLimiter } from "@/lib/rate-limit";
import { startWalletVerification } from "@/lib/social/paid-verification";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/verification/paid/wallet — the blue tick paid from the Frenz Coin wallet (0347, 2026-12-11: the "Rest of
 * the world" rail, funded with crypto). The price is the admin's; the tick comes through the same grant a card payment
 * uses. No body: nothing the browser sends decides the price.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sign in to get verified." }, { status: 401 });
  const { success } = await trackLimiter.limit(`verification-wallet:${user.id}`);
  if (!success) return NextResponse.json({ ok: false, error: "Too many requests." }, { status: 429 });
  const out = await startWalletVerification({ userId: user.id, inApp: platformOf(request) === "ios" });
  if (out.ok) return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  return NextResponse.json({ ok: false, error: out.error, reason: out.reason, availableCents: out.availableCents, neededCents: out.neededCents }, { status: out.status });
}
