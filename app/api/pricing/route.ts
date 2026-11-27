import { NextResponse } from "next/server";

import { getPricing } from "@/lib/monetization/pricing";
import { DEFAULT_SALE } from "@/lib/monetization/sale";

export const runtime = "nodejs";
export const revalidate = 300;

/**
 * GET /api/pricing — the Pro and Business DISPLAY prices (Admin → Pricing), for the small upgrade prompts that show a
 * price (the result card's Pro banner, 2026-10-24; the daily-limit upgrade sheet, 2026-11-27, with the crossed-out
 * original price and the season sale). Public, the same strings /pricing renders; cached at the edge for five minutes so
 * an admin price change reaches them quickly. Never an amount a checkout trusts.
 */
export async function GET() {
  const p = await getPricing();
  return NextResponse.json(
    {
      pro: { price: p.pro.price, period: p.pro.period, originalPrice: p.pro.originalPrice ?? "" },
      business: { price: p.business.price, period: p.business.period, originalPrice: p.business.originalPrice ?? "" },
      sale: p.sale ?? DEFAULT_SALE,
    },
    { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=3600" } },
  );
}
