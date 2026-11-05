import { NextResponse } from "next/server";
import { z } from "zod";

import { beginCryptoDeposit, myCryptoDeposit } from "@/lib/crypto/deposits";
import { getLandingSettings } from "@/lib/landing/settings";
import { aiJobCreateLimiter } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// the browser names an amount and a RAIL from the list it was offered — never an address (the server's setting)
const schema = z.object({ amountCents: z.number().int().positive().max(100_000_000), idempotencyKey: z.string().max(80), rail: z.string().max(40) }).strict();

/**
 * POST /api/coin/crypto-deposits — open a Frenz Coin deposit in a stablecoin (0319). Answers OUR address on the chosen
 * rail and the exact amount to send. Nothing is credited here, or when the member submits their transaction: an admin
 * checks it on the chain and approves it; the coins then land on the normal deposit hold.
 * GET — the member's own crypto deposit to show (open, else the latest decided one).
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const burst = await aiJobCreateLimiter.limit(`coin-crypto-deposit:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many requests — wait a moment." }, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const settings = await getLandingSettings();
  const out = await beginCryptoDeposit({ userId: user.id, amountCents: parsed.data.amountCents, idempotencyKey: parsed.data.idempotencyKey, railId: parsed.data.rail, config: settings.frenzCoin });
  if (!out.ok) return NextResponse.json({ error: out.error, reason: out.reason }, { status: out.status });
  return NextResponse.json(out, { headers: { "cache-control": "no-store" } });
}

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const deposit = await myCryptoDeposit(user.id).catch(() => null);
  return NextResponse.json({ ok: true, deposit }, { headers: { "cache-control": "private, no-store" } });
}
