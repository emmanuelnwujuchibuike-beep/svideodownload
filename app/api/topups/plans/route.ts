import { NextResponse } from "next/server";

import { storeReadLimiter } from "@/lib/rate-limit";
import { getRequestSupabase } from "@/lib/supabase/request-client";
import { bankTransferRate } from "@/lib/bachs/virtual-account-server";
import { NIGERIA_ONLY, priceKobo, TOPUP_COUNTRY } from "@/lib/topups/dtone-plans";
import { billsForCountry, plansForOperator, topupsState } from "@/lib/topups/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const NO_STORE = { "cache-control": "private, no-store" };

/**
 * GET /api/topups/plans?operatorId=… — a phone operator's airtime and data plans.
 * GET /api/topups/plans?country=NGA  — a country's bill plans (DT One Utilities).
 * Read live from DT One and priced on the server (0358). Fixed-value plans only; the coin price is exact.
 * Nigeria only; each plan also carries its naira price (priceKobo) at the rate a naira deposit buys coins at.
 */
export async function GET(request: Request) {
  // Website cookie or the native app's Bearer token; either is verified with getUser.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const burst = await storeReadLimiter.limit(`topup-read:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many requests — wait a moment." }, { status: 429 });
  const url = new URL(request.url);
  const operatorId = url.searchParams.get("operatorId");
  const country = url.searchParams.get("country");
  if (operatorId ? !/^\d{1,12}$/.test(operatorId) : !country || !/^[A-Za-z]{3}$/.test(country)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  if (country && country.toUpperCase() !== TOPUP_COUNTRY) return NextResponse.json({ error: NIGERIA_ONLY, reason: "country" }, { status: 400 });
  const state = await topupsState();
  if (!state.ok) return NextResponse.json({ error: "Top-ups aren't available right now.", reason: state.reason }, { status: 503 });
  try {
    const [plans, koboPerUsd] = await Promise.all([operatorId ? plansForOperator(operatorId, state) : billsForCountry(TOPUP_COUNTRY, state), bankTransferRate().catch(() => null)]);
    return NextResponse.json({ plans: plans.map((p) => ({ ...p, priceKobo: priceKobo(p.priceCents, koboPerUsd) })), koboPerUsd }, { headers: NO_STORE });
  } catch (e) {
    console.warn("[topups] plans failed", { error: e instanceof Error ? e.message.slice(0, 120) : "unknown" });
    return NextResponse.json({ error: "We couldn't load the plans. Try again." }, { status: 502 });
  }
}
