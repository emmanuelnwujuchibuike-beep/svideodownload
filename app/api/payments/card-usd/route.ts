import { NextResponse } from "next/server";

import { cardUsdSwitchOn } from "@/lib/bachs/card-usd-switch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/payments/card-usd → { on } — does the payment sheet show "Pay by card in USD"? (admin switch, default off) */
export async function GET() {
  return NextResponse.json({ on: await cardUsdSwitchOn() }, { headers: { "Cache-Control": "private, max-age=30" } });
}
