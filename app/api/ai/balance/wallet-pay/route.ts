import { NextResponse } from "next/server";
import { z } from "zod";

import { resolvePurchase } from "@/lib/ai/credits/wallet-config";
import { coinPayMessage, grantCoinPurchase, payWithCoins } from "@/lib/coin/pay-with-coins";
import { getLandingSettings } from "@/lib/landing/settings";
import { platformOf } from "@/lib/payments/eligibility";
import { aiJobCreateLimiter } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// the browser names a pack or a number of credits and a key for this tap — never an amount (the server prices it)
const schema = z.object({ packId: z.string().max(60).optional(), credits: z.number().int().positive().max(10_000_000).optional(), amountCents: z.number().int().positive().max(100_000_000).optional(), idempotencyKey: z.string().min(8).max(80).regex(/^[A-Za-z0-9_-]+$/) }).strict();

/**
 * POST /api/ai/balance/wallet-pay — AI credits paid from the Frenz Coin wallet (0347, 2026-12-11: the "Rest of the
 * world" rail, funded with crypto). The price is the pack's (or credits × the admin's cents per credit), in US dollars,
 * from AVAILABLE coins. The coins and the record of what they bought are one transaction; the credits follow at once,
 * idempotently, or from the reconcile if this request dies in between.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in first.", login: true }, { status: 401 });
  const burst = await aiJobCreateLimiter.limit(`ai-credits-wallet:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many attempts. Try again in a minute." }, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a pack or an amount." }, { status: 400 });
  const settings = await getLandingSettings();
  // the credit is the USD price: a wallet priced in another currency has no dollar price to take
  if (settings.frenzAiCurrency.toUpperCase() !== "USD") return NextResponse.json({ error: "Payments aren't available right now." }, { status: 503 });
  const plans = settings.frenzAiPlans;
  // the AI dashboard still names dollars: read as that many dollars' worth of credits, exactly like the top-up route
  const legacyCredits = parsed.data.amountCents !== undefined ? Math.floor(parsed.data.amountCents / Math.max(1, plans.credits.centsPerCredit)) : undefined;
  const purchase = resolvePurchase({ packId: parsed.data.packId, credits: parsed.data.credits ?? legacyCredits }, plans.wallet, plans.credits.centsPerCredit);
  if ("error" in purchase) return NextResponse.json({ error: purchase.error }, { status: 400 });

  const paid = await payWithCoins({ userId: user.id, purpose: "ai_credits", item: purchase.packId ?? null, cents: purchase.priceUsdCents, label: `Frenz AI credits · ${purchase.credits}`, idem: parsed.data.idempotencyKey, inApp: platformOf(request) === "ios" });
  if (!paid.ok) {
    const short = "availableCents" in paid ? { availableCents: paid.availableCents, neededCents: paid.neededCents } : {};
    return NextResponse.json({ error: coinPayMessage(paid.reason), reason: paid.reason, ...short }, { status: paid.reason === "insufficient" || paid.reason === "apple_coins_insufficient" ? 402 : paid.reason === "unavailable" ? 503 : 409 });
  }
  const granted = await grantCoinPurchase({ reference: paid.reference, user_id: user.id, purpose: "ai_credits", item_id: purchase.packId ?? null, cents: purchase.priceUsdCents, idem: parsed.data.idempotencyKey, status: paid.status });
  return NextResponse.json({ ok: true, granted, credits: purchase.credits, bonusCredits: purchase.bonusCredits, priceUsdCents: purchase.priceUsdCents, reference: paid.reference }, { headers: { "Cache-Control": "private, no-store" } });
}
