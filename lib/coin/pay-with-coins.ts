import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Pay from the Frenz Coin wallet (0347, 2026-12-11) — the "Rest of the world" rail for AI credits, the paid blue tick
 * and ad campaigns (owner: "rest of the world should use crypto payment alone through wallet"). Plans and Exclusive
 * have their own coin functions (0321, 0320).
 *
 *   1. The caller has already priced the purchase on the SERVER (a pack, the admin's price, an ad quote).
 *   2. `pay_with_coins` takes the coins and writes what is owed for them (coin_purchases, status paid) in ONE
 *      transaction. The idempotency key is unique per member and purpose: a retry returns the first payment.
 *   3. The grant (`grant`) is idempotent by its own key. Only once it lands is the purchase marked granted. A grant
 *      that failed stays `paid` and the 10-minute reconcile retries it (`reconcileOwedCoinPurchases`).
 */

export type CoinPurpose = "ai_credits" | "verification" | "ad_campaign";

export type CoinPayResult =
  | { ok: true; reference: string; already: boolean; status: "paid" | "granted" | "refunded" }
  | { ok: false; reason: "insufficient"; availableCents: number; neededCents: number }
  | { ok: false; reason: string };

/** The words a member sees for a refusal (the codes come from pay_with_coins and coin_wallet_block_reason). */
export function coinPayMessage(reason: string): string {
  switch (reason) {
    case "insufficient":
      return "Your wallet doesn't have enough Frenz Coin for this. Add funds with crypto first.";
    case "idempotency_conflict":
      return "This payment changed while it was being sent. Please try again.";
    case "invalid":
      return "This payment isn't valid. Please try again.";
    case "apple_coins_insufficient":
      return APPLE_COINS_MESSAGE;
    case "apple_restricted_coins":
    case "promo_restricted_coins":
      return "Coins bought on iPhone and promotional coins can't pay for this.";
    default:
      return "Your wallet can't make payments right now.";
  }
}

/** On iPhone only coins bought through Apple (and promotional coins) pay for things used in the app (owner, Q1, 0362). */
export const APPLE_COINS_MESSAGE = "On iPhone, pay with Frenz Coin bought in the app. Get coins in the app, then try again.";

/** The 0362 refusals the database raises, by name, from an RPC error message (null when it is something else). */
export function restrictedCoinReason(message: string | null | undefined): "apple_coins_insufficient" | "apple_restricted_coins" | "promo_restricted_coins" | null {
  const m = message ?? "";
  if (m.includes("apple_coins_insufficient")) return "apple_coins_insufficient";
  if (m.includes("apple_restricted_coins")) return "apple_restricted_coins";
  if (m.includes("promo_restricted_coins")) return "promo_restricted_coins";
  return null;
}

/**
 * `inApp` = a purchase made in the iPhone app (X-Client ios): `pay_with_coins_ios` takes it from Apple-bought and
 * promotional coins only, never web-funded ones (the database refuses otherwise, whatever this code does).
 */
export async function payWithCoins(input: { userId: string; purpose: CoinPurpose; item: string | null; cents: number; label: string; idem: string; inApp?: boolean }): Promise<CoinPayResult> {
  if (!Number.isSafeInteger(input.cents) || input.cents <= 0) return { ok: false, reason: "invalid" };
  const { data, error } = await createAdminClient().rpc(input.inApp ? "pay_with_coins_ios" : "pay_with_coins", { p_user: input.userId, p_purpose: input.purpose, p_item: input.item, p_cents: input.cents, p_label: input.label, p_idem: input.idem });
  if (error) {
    const restricted = restrictedCoinReason(error.message);
    if (restricted) return { ok: false, reason: restricted };
    console.error("[coin/pay] pay_with_coins failed", { purpose: input.purpose, code: error.code, message: error.message.slice(0, 160) });
    return { ok: false, reason: "unavailable" };
  }
  const r = data as { ok?: boolean; reason?: string; reference?: string; already?: boolean; status?: string; available?: number; needed?: number } | null;
  if (r?.ok && r.reference) return { ok: true, reference: r.reference, already: !!r.already, status: r.status === "granted" ? "granted" : r.status === "refunded" ? "refunded" : "paid" };
  if (r?.reason === "insufficient") return { ok: false, reason: "insufficient", availableCents: Number(r.available ?? 0), neededCents: Number(r.needed ?? input.cents) };
  return { ok: false, reason: r?.reason ?? "unavailable" };
}

export interface CoinPurchaseRow {
  reference: string;
  user_id: string;
  purpose: CoinPurpose;
  item_id: string | null;
  cents: number;
  idem: string;
  status: string;
}

export async function markCoinPurchaseGranted(reference: string, note: string): Promise<void> {
  const { error } = await createAdminClient().from("coin_purchases").update({ status: "granted", granted_at: new Date().toISOString(), grant_note: note.slice(0, 200) }).eq("reference", reference).eq("status", "paid");
  if (error) console.error("[coin/pay] mark granted failed", { reference, message: error.message.slice(0, 160) });
}

/** A purchase paid for, by its idempotency key (the ad attempt or verification reference that started it). */
export async function coinPurchaseByIdem(userId: string, purpose: CoinPurpose, idem: string): Promise<CoinPurchaseRow | null> {
  const { data } = await createAdminClient().from("coin_purchases").select("reference, user_id, purpose, item_id, cents, idem, status").eq("user_id", userId).eq("purpose", purpose).eq("idem", idem).maybeSingle();
  return (data as CoinPurchaseRow | null) ?? null;
}

/**
 * Deliver what a coin purchase bought — idempotent, so it is safe from the tap, the reconcile and a retry at once.
 * Returns true once it is delivered (now or before).
 */
export async function grantCoinPurchase(row: CoinPurchaseRow): Promise<boolean> {
  if (row.status === "granted") return true;
  if (row.status !== "paid") return false;
  try {
    let note = "";
    if (row.purpose === "ai_credits") {
      const { creditVerifiedCharacterReplaceRecharge } = await import("@/lib/ai/character-replace/recharge-server");
      // credit_product_balance is unique per (member, product, kind, reference): a second call credits nothing
      const c = await creditVerifiedCharacterReplaceRecharge({ userId: row.user_id, reference: row.reference, amountCents: Number(row.cents), currency: "USD", packId: row.item_id ?? undefined, channel: "wallet" });
      note = `credits ${c.credits}+${c.bonusCredits}`;
    } else if (row.purpose === "verification") {
      const { grantWalletVerification } = await import("@/lib/social/paid-verification");
      const out = await grantWalletVerification(row.idem, row.user_id, row.reference);
      if (out !== "paid") return false;
      note = "tick";
    } else {
      const [{ settleWalletAdAttempt }] = await Promise.all([import("@/lib/ads-platform/payment-server")]);
      const out = await settleWalletAdAttempt(createAdminClient(), row);
      if (!out) return false;
      note = "ad paid";
    }
    await markCoinPurchaseGranted(row.reference, note);
    return true;
  } catch (e) {
    console.error("[coin/pay] grant failed — the reconcile retries it", { reference: row.reference, purpose: row.purpose, error: e instanceof Error ? e.message.slice(0, 160) : "unknown" });
    return false;
  }
}

/** The 10-minute reconcile: coins taken whose grant never landed are delivered (bounded, oldest first). */
export async function reconcileOwedCoinPurchases(limit = 20): Promise<{ checked: number; granted: number }> {
  const out = { checked: 0, granted: 0 };
  const { data, error } = await createAdminClient()
    .from("coin_purchases")
    .select("reference, user_id, purpose, item_id, cents, idem, status")
    .eq("status", "paid")
    .lte("created_at", new Date(Date.now() - 60_000).toISOString())
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error || !data?.length) return out;
  for (const row of data as CoinPurchaseRow[]) {
    out.checked += 1;
    if (await grantCoinPurchase(row)) out.granted += 1;
  }
  return out;
}
