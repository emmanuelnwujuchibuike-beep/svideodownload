import { NextResponse } from "next/server";

import { readPricing } from "@/lib/monetization/pricing";
import { DEFAULT_SALE } from "@/lib/monetization/sale";

export const runtime = "nodejs";
/*
  🔴 Answered per request (cached at the edge by the header below), NOT generated at build time (owner, 2026-11-27: "the
  pricing on the result card is showing the business price and no slashing"). With `revalidate = 300` this route was
  rendered on the CI runner, and a database read that failed there was baked in as the built-in "$4.99" — no original
  price, so no slash — for every visitor until the next regeneration.
*/
export const dynamic = "force-dynamic";

/**
 * GET /api/pricing — the Pro and Business DISPLAY prices (Admin → Pricing), for the small upgrade prompts that show a
 * price (the result card's Pro banner, 2026-10-24; the daily-limit upgrade sheet and the earn-credits card, 2026-11-27,
 * with the crossed-out original price and the season sale). Public, the same strings /pricing renders; cached at the
 * edge for five minutes so an admin price change reaches them quickly. Never an amount a checkout trusts.
 *
 * When the prices cannot be read: 503, not cached — every prompt then shows no price rather than a made-up one.
 */
export async function GET() {
  const p = await readPricing();
  if (!p) return NextResponse.json({ error: "Prices unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
  return NextResponse.json(
    {
      pro: { price: p.pro.price, period: p.pro.period, originalPrice: p.pro.originalPrice ?? "" },
      business: { price: p.business.price, period: p.business.period, originalPrice: p.business.originalPrice ?? "" },
      sale: p.sale ?? DEFAULT_SALE,
    },
    { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=3600" } },
  );
}
