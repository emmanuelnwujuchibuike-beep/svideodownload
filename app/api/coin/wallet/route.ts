import { NextResponse } from "next/server";

import { coinWalletSummary } from "@/lib/coin/wallet";
import { getLandingSettings } from "@/lib/landing/settings";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/coin/wallet — the signed-in member's Frenz Coin wallet (Part 4): available, pending, held and total, the
 * deposits still on hold with their release times, and what the wallet can do right now. Their own wallet only.
 */
export async function GET(request: Request) {
  // Website cookie or the native app's Bearer token; either is verified with getUser.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const settings = await getLandingSettings();
  const out = await coinWalletSummary(user.id, settings.frenzCoin);
  if (!out) return NextResponse.json({ error: "Couldn't load your wallet." }, { status: 503 });
  return NextResponse.json(out, { headers: { "cache-control": "private, no-store" } });
}
