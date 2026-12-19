import { refuseForPlatform } from "@/lib/payments/eligibility";
import { NextResponse } from "next/server";
import { z } from "zod";

import { beginCoinDeposit } from "@/lib/coin/deposits";
import { getLandingSettings } from "@/lib/landing/settings";
import { africaCheckout } from "@/lib/payments/region";
import { aiJobCreateLimiter } from "@/lib/rate-limit";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// `provider`: only the member's pick among the rails the router offers (0299) — never an amount, never a rail it doesn't offer
// `region`: the member's manual pick on the region page (2026-12-11) — checked against the device's location, never trusted
// `provider`: tolerated from a cached older app, never read (Korapay is the only card rail)
const schema = z.object({ amountCents: z.number().int().positive().max(100_000_000), idempotencyKey: z.string().max(80), region: z.string().max(10).optional(), provider: z.string().max(20).optional() }).strict();

/**
 * POST /api/coin/deposits — start a Frenz Coin deposit (Part 4). The member is the session; the amount is checked against
 * the admin's audited frenzCoin rules here and again in the database; the attempt is recorded BEFORE the checkout opens
 * (Korapay, for a member in Africa — 2026-12-11). Nothing is credited here: the
 * webhook, the return check or the sweep settles it once the payment is VERIFIED with that provider, and the coins then
 * sit on hold before they can be spent.
 */
export async function POST(request: Request) {
  // 0362: on iPhone coins are bought through Apple only (lib/sdk/payments.ts coin_pack)
  const notHere = await refuseForPlatform(request, "coin_pack", "bachs");
  if (notHere) return notHere;
  // Website cookie or the native app's Bearer token; either is verified with getUser.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (!user.email) return NextResponse.json({ error: "Add an email address to your account first." }, { status: 400 });
  const burst = await aiJobCreateLimiter.limit(`coin-deposit:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many requests — wait a moment." }, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  // Africa pays with Korapay (the device's own location must be in Africa); the rest of the world deposits crypto
  const where = africaCheckout(request.headers, parsed.data.region);
  if (!where.ok) return NextResponse.json({ error: where.error, reason: where.code, code: where.code }, { status: where.status });
  const settings = await getLandingSettings();
  const out = await beginCoinDeposit({ userId: user.id, email: user.email, amountCents: parsed.data.amountCents, idempotencyKey: parsed.data.idempotencyKey, config: settings.frenzCoin, africaCountry: where.country });
  if (!out.ok) return NextResponse.json({ error: out.error, reason: out.reason }, { status: out.status });
  return NextResponse.json(out, { headers: { "cache-control": "no-store" } });
}
