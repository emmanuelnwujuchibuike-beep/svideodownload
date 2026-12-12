import { NextResponse } from "next/server";

import { bachsChargeFor, bachsMethodsLabel } from "@/lib/bachs/charge";
import { bachsEnabled } from "@/lib/bachs/config";
import { africaCheckout } from "@/lib/payments/region";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/payments/africa-quote?usd=<cents> — what an Africa checkout will charge THIS member, before they pay (owner
 * 2026-12-11): naira and "Card or bank transfer" in Nigeria, the dollar price and "Card" elsewhere in Africa (Bachs).
 * Asked only when the member picks Africa on the payment sheet. The country is the server's own reading (device zone,
 * then IP) — never the browser's word. Display only: the checkout decides again, the same way, and pins what it charges.
 */
export async function GET(request: Request) {
  const usd = Number(new URL(request.url).searchParams.get("usd"));
  if (!Number.isInteger(usd) || usd <= 0 || usd > 10_000_000) return NextResponse.json({ ok: false }, { status: 400 });
  const where = africaCheckout(request.headers, "africa");
  const headers = { "cache-control": "private, no-store" };
  if (!where.ok || !bachsEnabled()) return NextResponse.json({ ok: false }, { headers });
  const charge = await bachsChargeFor(usd, where.country);
  if (!charge.ok) return NextResponse.json({ ok: false }, { headers });
  return NextResponse.json({ ok: true, currency: charge.currency, amountMinor: charge.amountMinor, methods: bachsMethodsLabel(charge.currency) }, { headers });
}
