import { NextResponse } from "next/server";

import { appleIapEnabled, appleProducts } from "@/lib/apple/transactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/apple/products — the App Store products the iPhone app may offer right now (0362): what each gives (coins
 * or an AI plan), never a price (StoreKit shows Apple's localized price). Empty while Apple purchases are switched off.
 * Public: it names product ids, which are visible in the App Store anyway.
 */
export async function GET() {
  const enabled = appleIapEnabled();
  const products = enabled ? (await appleProducts()).filter((p) => p.enabled).map((p) => ({ productId: p.productId, kind: p.kind, coinCents: p.coinCents ?? null, plan: p.plan ?? null })) : [];
  return NextResponse.json({ enabled, products }, { headers: { "Cache-Control": "private, no-store" } });
}
