import { NextResponse } from "next/server";

import { cardUsdSettings } from "@/lib/bachs/card-usd-switch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/payments/card-usd → { on, feeCents } — does the payment sheet show "Pay by card in USD", and its card fee? (admin, default off) */
export async function GET() {
  // no browser cache (the site-wide API no-store rule): the server keeps the switch for 30 s itself
  const { on, feeCents } = await cardUsdSettings();
  return NextResponse.json(on ? { on, feeCents } : { on });
}
