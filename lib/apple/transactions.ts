import "server-only";

import { appleIapEnabled, appleSandboxAllowed } from "@/lib/apple/config";
import { verifyAppleJws, jwsDigest, type JwsRefusal } from "@/lib/apple/jws";
import { getLandingSettings } from "@/lib/landing/settings";
import { APPLE_BUNDLE_ID, type AppleProductConfig } from "@/lib/sdk/payments";
import { createAdminClient } from "@/lib/supabase/admin";

type AppleProduct = AppleProductConfig;

/**
 * Apple in-app purchases on the server (0362, Financial Ecosystem 2.0). The app sends the StoreKit 2 signed transaction
 * it got from Apple; App Store Server Notifications V2 send renewals, expiries and refunds. Both land here, and only a
 * payload whose chain is Apple's (lib/apple/jws.ts) moves anything. What each product gives is the admin's
 * (Admin → Frenz Coin → Apple, `frenzCoin.apple.products`), never the app's.
 *
 *   - A coin pack (consumable): `grant_apple_coins` adds Frenz Coin, marked as Apple-bought (restricted: never sent,
 *     never Marketplace, never withdrawn — no coin is).
 *   - AI Pro / Max (auto-renewable): the one AI plan row (ai_subscriptions) with provider 'apple'. A member who already
 *     has a plan billed elsewhere is never given a second one: the transaction is kept as `refused` for an admin.
 *   - A refund or revocation takes back what is left of the credits, or ends the Apple plan.
 *
 * The purchase is tied to the Frenz account by `appAccountToken`, which the app sets to the member's id when it starts
 * the purchase. A transaction for another account, or for a product not in APPLE_PRODUCTS, grants nothing.
 */

export { appleIapEnabled };

/** The admin's App Store products that may grant (enabled or not: a product switched off later still restores). */
export async function appleProducts(): Promise<AppleProduct[]> {
  return (await getLandingSettings()).frenzCoin.apple.products;
}

export interface AppleTransactionPayload extends Record<string, unknown> {
  transactionId?: string;
  originalTransactionId?: string;
  bundleId?: string;
  productId?: string;
  purchaseDate?: number;
  expiresDate?: number;
  quantity?: number;
  type?: string;
  appAccountToken?: string;
  environment?: string;
  revocationDate?: number;
  revocationReason?: number;
  signedDate?: number;
}

export type AppleRefusal =
  | JwsRefusal
  | "disabled"
  | "wrong_app"
  | "sandbox_off"
  | "unknown_product"
  | "other_account"
  | "other_active_subscription"
  | "unavailable";

export type AppleOutcome =
  | { ok: true; kind: AppleProduct["kind"]; status: "granted" | "revoked" | "expired"; already: boolean; coinCents?: number; plan?: string; expiresAt?: string | null }
  | { ok: false; reason: AppleRefusal };

const iso = (ms: unknown): string | null => (typeof ms === "number" && Number.isFinite(ms) ? new Date(ms).toISOString() : null);

/** The checks every verified transaction must pass before it is written. Pure, for the tests. */
export function checkTransaction(t: AppleTransactionPayload, userId: string | null, products: readonly AppleProduct[], sandboxOk = appleSandboxAllowed()): { ok: true; product: AppleProduct } | { ok: false; reason: AppleRefusal } {
  if (t.bundleId !== APPLE_BUNDLE_ID) return { ok: false, reason: "wrong_app" };
  if (t.environment !== "Production" && !(t.environment === "Sandbox" && sandboxOk)) return { ok: false, reason: "sandbox_off" };
  if (typeof t.transactionId !== "string" || !t.transactionId || typeof t.originalTransactionId !== "string") return { ok: false, reason: "malformed" };
  const product = products.find((p) => p.productId === t.productId) ?? null;
  if (!product) return { ok: false, reason: "unknown_product" };
  if (userId && (typeof t.appAccountToken !== "string" || t.appAccountToken.toLowerCase() !== userId.toLowerCase())) return { ok: false, reason: "other_account" };
  return { ok: true, product };
}

/** A signed transaction from the app (a purchase or a restore). The member is the signed-in caller. */
export async function applySignedTransaction(userId: string, jws: string): Promise<AppleOutcome> {
  if (!appleIapEnabled()) return { ok: false, reason: "disabled" };
  const v = verifyAppleJws<AppleTransactionPayload>(jws);
  if (!v.ok) return { ok: false, reason: v.reason };
  return applyVerified(v.payload, userId, jwsDigest(jws));
}

async function applyVerified(t: AppleTransactionPayload, userId: string, digest: string): Promise<AppleOutcome> {
  const c = checkTransaction(t, userId, await appleProducts());
  if (!c.ok) return c;
  const db = createAdminClient();
  const id = t.transactionId as string;
  const { data: existing } = await db.from("apple_iap_transactions").select("user_id, status").eq("transaction_id", id).maybeSingle();
  if (existing && (existing as { user_id: string }).user_id !== userId) return { ok: false, reason: "other_account" };
  if (!existing) {
    const { error } = await db.from("apple_iap_transactions").insert({
      transaction_id: id,
      original_transaction_id: t.originalTransactionId,
      user_id: userId,
      product_id: c.product.productId,
      kind: c.product.kind,
      environment: t.environment,
      app_account_token: t.appAccountToken ?? null,
      quantity: Math.max(1, Math.min(10, Number(t.quantity ?? 1) || 1)),
      coin_cents: c.product.coinCents ?? null,
      plan: c.product.plan ?? null,
      purchase_date: iso(t.purchaseDate),
      expires_date: iso(t.expiresDate),
      payload_sha256: digest,
    });
    // a unique violation is the same transaction arriving twice at once: the row is there either way
    if (error && error.code !== "23505") {
      console.error("[apple] transaction write failed", { code: error.code, message: error.message.slice(0, 160) });
      return { ok: false, reason: "unavailable" };
    }
  }
  if (typeof t.revocationDate === "number") return revoke(id, c.product, userId, t);
  return grant(id, c.product, userId, t);
}

async function grant(id: string, product: AppleProduct, userId: string, t: AppleTransactionPayload): Promise<AppleOutcome> {
  const db = createAdminClient();
  if (product.kind === "coin_pack") {
    const { data, error } = await db.rpc("grant_apple_coins", { p_transaction_id: id });
    const r = data as { ok?: boolean; already?: boolean; reason?: string } | null;
    if (error || !r?.ok) {
      if (r?.reason === "revoked") return { ok: true, kind: product.kind, status: "revoked", already: true };
      console.error("[apple] coin grant failed", { id, reason: r?.reason ?? error?.message?.slice(0, 160) });
      return { ok: false, reason: "unavailable" };
    }
    return { ok: true, kind: product.kind, status: "granted", already: !!r.already, coinCents: product.coinCents };
  }
  if (product.kind === "ai_plan" && product.plan) {
    const expiresAt = iso(t.expiresDate);
    const { getAiSubscription, upsertAiSubscription } = await import("@/lib/ai/credits/subscription");
    const current = await getAiSubscription(userId);
    if (current?.active && current.provider !== "apple") {
      await db.from("apple_iap_transactions").update({ status: "refused", refusal: "other_active_subscription", updated_at: new Date().toISOString() }).eq("transaction_id", id).eq("status", "verified");
      return { ok: false, reason: "other_active_subscription" };
    }
    const live = !!expiresAt && new Date(expiresAt).getTime() > Date.now();
    await upsertAiSubscription({
      userId,
      plan: product.plan,
      status: live ? "active" : "expired",
      provider: "apple",
      planCode: product.productId,
      subscriptionRef: t.originalTransactionId ?? null,
      reference: `apple_${id}`,
      currentPeriodStart: iso(t.purchaseDate),
      currentPeriodEnd: expiresAt,
    });
    await db.from("apple_iap_transactions").update({ status: "granted", granted_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("transaction_id", id).eq("status", "verified");
    return { ok: true, kind: product.kind, status: live ? "granted" : "expired", already: false, plan: product.plan, expiresAt };
  }
  return { ok: false, reason: "unknown_product" };
}

async function revoke(id: string, product: AppleProduct, userId: string, t: AppleTransactionPayload): Promise<AppleOutcome> {
  const db = createAdminClient();
  if (product.kind === "coin_pack") {
    // a refund before the grant landed: grant first so the ledger shows both movements, then take it back
    await db.rpc("grant_apple_coins", { p_transaction_id: id });
    const { error } = await db.rpc("revoke_apple_coins", { p_transaction_id: id, p_revocation_date: iso(t.revocationDate), p_reason: Number(t.revocationReason ?? 0) });
    if (error) return { ok: false, reason: "unavailable" };
    return { ok: true, kind: product.kind, status: "revoked", already: false };
  }
  await db.from("apple_iap_transactions").update({ status: "revoked", revocation_date: iso(t.revocationDate), revocation_reason: Number(t.revocationReason ?? 0), revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("transaction_id", id);
  await endApplePlan(userId, t.originalTransactionId ?? null, "expired");
  return { ok: true, kind: product.kind, status: "revoked", already: false };
}

/** End the Apple-billed plan of this member — never a plan billed by anyone else. */
async function endApplePlan(userId: string, originalTransactionId: string | null, status: "expired" | "canceled"): Promise<void> {
  const { getAiSubscription, upsertAiSubscription } = await import("@/lib/ai/credits/subscription");
  const current = await getAiSubscription(userId);
  if (!current || current.provider !== "apple") return;
  if (originalTransactionId && current.subscriptionRef && current.subscriptionRef !== originalTransactionId) return;
  await upsertAiSubscription({ userId, plan: null, status, provider: "apple" });
}

/* ── App Store Server Notifications V2 ───────────────────────────────────── */

interface NotificationPayload extends Record<string, unknown> {
  notificationType?: string;
  subtype?: string;
  notificationUUID?: string;
  data?: { bundleId?: string; environment?: string; signedTransactionInfo?: string; signedRenewalInfo?: string };
}

/** Whose purchase a notification is about: the account that first sent us this subscription or transaction. */
async function ownerOf(t: AppleTransactionPayload): Promise<string | null> {
  const db = createAdminClient();
  const keys = [t.originalTransactionId, t.transactionId].filter((x): x is string => typeof x === "string");
  for (const k of keys) {
    const { data } = await db.from("apple_iap_transactions").select("user_id").eq("original_transaction_id", k).limit(1).maybeSingle();
    if (data) return (data as { user_id: string }).user_id;
  }
  // a first purchase whose app call never arrived: the token the app set is the member's id
  if (typeof t.appAccountToken === "string" && /^[0-9a-f-]{36}$/i.test(t.appAccountToken)) {
    const { data } = await db.from("profiles").select("id").eq("id", t.appAccountToken).maybeSingle();
    if (data) return t.appAccountToken;
  }
  return null;
}

export async function applyNotification(signedPayload: string): Promise<{ ok: true; outcome: string } | { ok: false; reason: AppleRefusal | "duplicate" }> {
  if (!appleIapEnabled()) return { ok: false, reason: "disabled" };
  const v = verifyAppleJws<NotificationPayload>(signedPayload);
  if (!v.ok) return { ok: false, reason: v.reason };
  const n = v.payload;
  if (n.data?.bundleId !== APPLE_BUNDLE_ID) return { ok: false, reason: "wrong_app" };
  const db = createAdminClient();
  const eventId = typeof n.notificationUUID === "string" ? n.notificationUUID : jwsDigest(signedPayload);
  const { error: dup } = await db.from("payment_provider_events").insert({ provider: "apple", event_id: eventId, event_type: `${n.notificationType ?? "?"}${n.subtype ? `.${n.subtype}` : ""}` });
  if (dup?.code === "23505") {
    // processed before → nothing to do. Received but never finished (this server died mid-way) → finish it now: every
    // step below is idempotent by the transaction id.
    const { data: seen } = await db.from("payment_provider_events").select("processed_at").eq("provider", "apple").eq("event_id", eventId).maybeSingle();
    if ((seen as { processed_at: string | null } | null)?.processed_at) return { ok: false, reason: "duplicate" };
  } else if (dup) {
    return { ok: false, reason: "unavailable" };
  }
  const finish = async (outcome: string) => {
    await db.from("payment_provider_events").update({ processed_at: new Date().toISOString(), outcome: outcome.slice(0, 120) }).eq("provider", "apple").eq("event_id", eventId);
    return { ok: true as const, outcome };
  };
  const inner = n.data?.signedTransactionInfo;
  if (!inner) return finish(`no transaction (${n.notificationType ?? "?"})`);
  const tv = verifyAppleJws<AppleTransactionPayload>(inner);
  if (!tv.ok) return finish(`inner transaction refused: ${tv.reason}`);
  const t = tv.payload;
  const userId = await ownerOf(t);
  if (!userId) return finish("no Frenz account for this purchase");
  switch (n.notificationType) {
    case "SUBSCRIBED":
    case "DID_RENEW":
    case "OFFER_REDEEMED":
    case "ONE_TIME_CHARGE": {
      const out = await applyVerified(t, userId, jwsDigest(inner));
      return finish(out.ok ? `${out.status}` : `refused: ${out.reason}`);
    }
    case "REFUND":
    case "REVOKE": {
      const out = await applyVerified({ ...t, revocationDate: t.revocationDate ?? Date.now() }, userId, jwsDigest(inner));
      return finish(out.ok ? "revoked" : `refused: ${out.reason}`);
    }
    case "EXPIRED":
    case "GRACE_PERIOD_EXPIRED":
      await endApplePlan(userId, t.originalTransactionId ?? null, "expired");
      return finish("expired");
    case "DID_CHANGE_RENEWAL_STATUS": {
      const { getAiSubscription } = await import("@/lib/ai/credits/subscription");
      const current = await getAiSubscription(userId);
      if (current?.provider === "apple") {
        await db.from("ai_subscriptions").update({ cancel_at_period_end: n.subtype === "AUTO_RENEW_DISABLED", updated_at: new Date().toISOString() }).eq("user_id", userId).eq("provider", "apple");
      }
      return finish(`renewal ${n.subtype ?? "changed"}`);
    }
    default:
      return finish(`ignored ${n.notificationType ?? "?"}`);
  }
}

/**
 * A plan Apple still renews for this member. Any other way of buying an AI plan refuses while it is true, so nobody
 * pays twice for one plan (Apple can't be cancelled from here: only in iPhone Settings).
 */
export async function appleRenewingAiPlan(userId: string): Promise<boolean> {
  const { getAiSubscription } = await import("@/lib/ai/credits/subscription");
  const s = await getAiSubscription(userId);
  return !!s && s.provider === "apple" && s.active && !s.cancelAtPeriodEnd;
}

export const APPLE_RENEWING_MESSAGE = "Your AI plan is billed by Apple and still renews. Cancel it on your iPhone in Settings → your name → Subscriptions first. You keep it to the end of the period you paid for.";
