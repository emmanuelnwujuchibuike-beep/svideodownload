import "server-only";

import { resolvePurchase, type Purchase } from "@/lib/ai/credits/wallet-config";
import { resolveHeldTopups } from "@/lib/ai/wallet/reconcile-topups";
import { korapayChargeFor } from "@/lib/korapay/charge";
import { createKorapayCheckout, korapayFailureIsDefinite, korapayReturnUrl } from "@/lib/korapay/client";
import { korapayEnabled } from "@/lib/korapay/config";
import { getLandingSettings } from "@/lib/landing/settings";
import { newKorapayReference } from "@/lib/payments/references";
import { SITE_URL } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Begin a purchase of Frenz AI CREDITS (0184) into THE Frenz AI wallet (the
 * product wallet — one wallet since 0155). Shared by /api/ai/character-replace/topup
 * and /api/ai/balance/topup, so a member reaching either endpoint pays into
 * the same place under the same rules.
 *
 * 🔴 WHAT IS BOUGHT COMES FROM THE SERVER'S OFFER (`frenzAiPlans.wallet`),
 * never the body: a pack id names an enabled pack, a typed number of credits
 * must sit inside the custom bounds. The price is credits × centsPerCredit in
 * USD. Nothing here credits anything: the credit happens when the webhook or
 * the verify-on-return route confirms the payment, idempotently on the reference.
 *
 * ── WHICH RAIL (owner 2026-12-11) ──────────────────────────────────────────
 * Korapay only, for a member the route has already confirmed is in Africa (lib/payments/region.ts `africaCheckout`).
 * Paystack and Flutterwave take no new top-ups; the rest of the world pays in crypto through the Frenz Coin wallet.
 */
export type TopupStart = { ok: true; url: string; credits: number; bonusCredits: number; priceUsdCents: number; provider: "korapay" } | { ok: false; status: number; error: string };

export async function beginCharacterReplaceTopup(opts: {
  userId: string;
  email: string;
  /** A pack id from the public offer. */
  packId?: unknown;
  /** A typed number of credits (custom amount). */
  credits?: unknown;
  /** Before 0184 the sheet sent dollars; a cached app may still. Read as that many dollars' worth of credits. */
  amountCents?: unknown;
  returnTo: unknown;
  /** The country `africaCheckout` confirmed (device zone first, then IP) — picks the member's currency (DCC). */
  africaCountry: string;
}): Promise<TopupStart> {
  const settings = await getLandingSettings();
  const plans = settings.frenzAiPlans;
  const cpc = plans.credits.centsPerCredit;
  const legacyCredits = typeof opts.amountCents === "number" && Number.isFinite(opts.amountCents) ? Math.floor(opts.amountCents / Math.max(1, cpc)) : undefined;
  const purchase = resolvePurchase({ packId: opts.packId, credits: opts.credits ?? legacyCredits }, plans.wallet, cpc);
  if ("error" in purchase) return { ok: false, status: 400, error: purchase.error };
  // the credit is the USD price on the row: a wallet priced in another currency has no dollar price to charge
  if (settings.frenzAiCurrency.toUpperCase() !== "USD") return { ok: false, status: 503, error: "Payments aren't available right now." };
  if (!korapayEnabled()) return { ok: false, status: 503, error: "Payments aren't available right now." };

  // Part 3: an earlier checkout whose creation outcome was unknown is resolved first — never two at once
  const held = await resolveHeldTopups(opts.userId);
  if (held === "unavailable") return { ok: false, status: 503, error: "Payments aren't available right now." };
  if (held === "held") return { ok: false, status: 409, error: "Your last payment is still being confirmed. Try again in a few minutes." };
  return beginKorapayTopup(opts, purchase);
}

/**
 * 🔴 The attempt row is written BEFORE the provider is called, and synchronously. A row that can't be written stops the
 * checkout — nothing was created anywhere.
 */
async function insertAttempt(row: Record<string, unknown>): Promise<boolean> {
  const { error } = await createAdminClient().from("ai_topup_attempts").insert({ status: "pending", purpose: "wallet_topup", ...row });
  if (error) console.error("[ai/topup] attempt record failed — checkout not opened", { reference: row.reference, provider: row.provider, message: error.message });
  return !error;
}

/** The Korapay rail: the dollar list price, converted by Korapay into the member's currency (DCC). */
async function beginKorapayTopup(opts: { userId: string; email: string; returnTo: unknown; africaCountry: string }, purchase: Purchase): Promise<TopupStart> {
  const amount = purchase.priceUsdCents;
  // what Korapay charges (naira at the live rate, or the dollars): the row pins it and a verified charge must match it exactly
  const charge = await korapayChargeFor(amount, opts.africaCountry);
  if (!charge.ok) return { ok: false, status: 503, error: "Payments aren't available right now." };
  const reference = newKorapayReference("wallet_topup");
  const recorded = await insertAttempt({ reference, user_id: opts.userId, provider: "korapay", amount_cents: amount, currency: "USD", provider_amount: charge.amountMinor, provider_currency: charge.currency, fx_minor_per_usd: charge.fxMinorPerUsd, credits: purchase.credits, item_id: purchase.packId });
  if (!recorded) return { ok: false, status: 503, error: "Payments aren't available right now." };
  try {
    const { url, paymentCurrency } = await createKorapayCheckout({ reference, charge, email: opts.email, redirectUrl: korapayReturnUrl(`${SITE_URL}${safeReturnTo(opts.returnTo)}`, reference), notificationUrl: `${SITE_URL}/api/korapay/webhook`, narration: "Frenz AI credits", country: opts.africaCountry, metadata: { credits: String(purchase.credits) } });
    await createAdminClient().from("ai_topup_attempts").update({ checkout_url: url, updated_at: new Date().toISOString() }).eq("reference", reference);
    console.info("[payments] checkout_created", { provider: "korapay", purpose: "wallet_topup", userId: opts.userId, reference, paymentCurrency });
    return { ok: true, url, credits: purchase.credits, bonusCredits: purchase.bonusCredits, priceUsdCents: amount, provider: "korapay" };
  } catch (e) {
    const definite = korapayFailureIsDefinite(e);
    await createAdminClient()
      .from("ai_topup_attempts")
      .update(definite ? { status: "failed", status_reason: "korapay refused the checkout", updated_at: new Date().toISOString() } : { status: "verification_required", status_reason: "korapay checkout outcome unknown", updated_at: new Date().toISOString() })
      .eq("reference", reference);
    // never the provider's message: it can carry the request back
    console.error("[ai/topup] korapay initialize failed", { userId: opts.userId, reference, definite, error: e instanceof Error ? e.name : "unknown", message: e instanceof Error ? e.message.slice(0, 200) : null });
    // 503, never 502: Cloudflare replaces an origin 502 with its own HTML page
    return definite ? { ok: false, status: 503, error: "We couldn't start that payment. Try again." } : { ok: false, status: 503, error: "We couldn't confirm the payment page opened. Nothing more will be charged — try again in a few minutes." };
  }
}

/**
 * Where a payment page may send the member back: ALWAYS the credits page of
 * the section they were in (/ai/usage or /studio/ai/usage). That page is the
 * one that verifies the return and shows "verifying → added / still
 * confirming" — a tool page would show nothing while the webhook credits.
 * Anything else (an unknown path, a foreign host) becomes /ai/usage.
 */
export function safeReturnTo(value: unknown): string {
  return typeof value === "string" && (value === "/studio/ai" || value.startsWith("/studio/ai/")) ? "/studio/ai/usage" : "/ai/usage";
}
