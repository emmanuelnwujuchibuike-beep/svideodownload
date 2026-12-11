import { NextResponse } from "next/server";

import { africaCheckout } from "@/lib/payments/region";
import { trackLimiter } from "@/lib/rate-limit";
import { startVerificationCheckout } from "@/lib/social/paid-verification";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/verification/paid — open (or reuse) a checkout for the blue tick (0268): Korapay, for a member in Africa (2026-12-11 — the pick is checked against the device's own location; the rest of the world pays from the wallet). The price is
 * the admin's (lib/social/paid-verification.ts); the tick comes only from Paystack's verified charge.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sign in to get verified." }, { status: 401 });
  const { success } = await trackLimiter.limit(`verification-checkout:${user.id}`);
  if (!success) return NextResponse.json({ ok: false, error: "Too many requests." }, { status: 429 });
  // the body names where the member is paying from — anything else is ignored, never an amount
  const sent = (await request.json().catch(() => null)) as { region?: unknown } | null;
  const where = africaCheckout(request.headers, sent?.region);
  if (!where.ok) return NextResponse.json({ ok: false, error: where.error, code: where.code }, { status: where.status });
  const out = await startVerificationCheckout({ userId: user.id, email: user.email ?? "", africaCountry: where.country });
  return out.ok ? NextResponse.json(out, { headers: { "Cache-Control": "private, no-store" } }) : NextResponse.json({ ok: false, error: out.error }, { status: out.status });
}
