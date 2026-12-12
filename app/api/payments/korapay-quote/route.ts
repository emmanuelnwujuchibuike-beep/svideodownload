import { NextResponse } from "next/server";

import { korapayChargeFor, korapayMethodsLabel } from "@/lib/korapay/charge";
import { korapayEnabled } from "@/lib/korapay/config";
import { africaCheckout } from "@/lib/payments/region";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/payments/korapay-quote?usd=<cents> — what an Africa checkout will charge THIS member, before they pay (owner
 * 2026-12-11: "show currency base of country on our side, and show type of payment base on country, like mobile money").
 * Asked only when the member picks Africa on the payment sheet. The country is the server's own reading (device zone,
 * then IP) — never the browser's word. Display only: the checkout decides again, the same way, and pins what it charges.
 */
export async function GET(request: Request) {
  const usd = Number(new URL(request.url).searchParams.get("usd"));
  if (!Number.isInteger(usd) || usd <= 0 || usd > 10_000_000) return NextResponse.json({ ok: false }, { status: 400 });
  const where = africaCheckout(request.headers, "africa");
  if (!where.ok || !korapayEnabled()) return NextResponse.json({ ok: false }, { headers: { "cache-control": "private, no-store" } });
  const charge = await korapayChargeFor(usd, where.country);
  if (!charge.ok) return NextResponse.json({ ok: false }, { headers: { "cache-control": "private, no-store" } });
  return NextResponse.json(
    { ok: true, currency: charge.currency, amountMinor: charge.amountMinor, methods: korapayMethodsLabel(charge.currency) },
    { headers: { "cache-control": "private, no-store" } },
  );
}
