import "server-only";

import { randomUUID } from "node:crypto";

import { emailMember } from "@/lib/email/member-email";
import { getLandingSettings } from "@/lib/landing/settings";
import { categoryForType } from "@/lib/social/notifications";
import { sendSmartPush } from "@/lib/notifications/smart-delivery";
import { createAdminClient } from "@/lib/supabase/admin";

import { RENEW_WINDOW_DAYS } from "./lifecycle";
import { subPurchasePlan } from "./server";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  EXCLUSIVE SUBSCRIPTIONS PAID FROM THE FRENZ COIN WALLET — and renewed from it (owner, 2026-11-03; migration 0320)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Pay: the SAME purchase rules as a card checkout (`subPurchasePlan`: visibility, blocks, the creator's price and option,
 * the renewal window), then ONE database transaction (`pay_sub_with_coins`): the member's standing, available coins (never
 * on hold), the coin debit and the existing settle_sub_purchase — access, the creator's earning and its hold, the
 * affiliate trigger. 1 FC = $1, so the coin price IS the dollar price + the purchase fee, as on a card.
 *
 * Renew: a member who switches "Renew from my wallet" on (`coin_autorenewals`) is renewed by the 10-minute sweep in the
 * last day of their access (or up to 2 days after it ended): one month at the creator's CURRENT price. If the wallet
 * can't cover it — or the creator stopped selling — the member is told ONCE for that period, by push and email, and the
 * sweep keeps trying quietly until the grace runs out (a top-up in between renews them).
 */

/**
 * Financial Ecosystem 2.0 (owner, 2026-12-19): "Exclusive Sub must not use Frenz Coin." Exclusive Sub is its own
 * financial system — bought on the website through BACHs, with its own records, earnings and withdrawals. Paying,
 * switching on renewal and the renewal sweep below all stop here; 0362 refuses a coin payment for Exclusive in the
 * database too. Subscriptions already paid run to their end, and members who had "renew from my wallet" on are told
 * once, before their access ends, to renew on the website.
 */
export const EXCLUSIVE_NEVER_FROM_COIN = true;
export const EXCLUSIVE_COIN_MESSAGE = "Exclusive Sub is paid on the Frenz website with BACHs. Frenz Coin can't be used for it.";

const MISSING = (m: string) => /pay_sub_with_coins|coin_autorenewals|schema cache|does not exist/i.test(m);
const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
type Fail = { ok: false; status: number; reason: string; error: string };
const fail = (status: number, reason: string, error: string): Fail => ({ ok: false, status, reason, error });

export type CoinSubPay = { ok: true; periodEnd: string | null; balanceCents: number; totalCents: number } | (Fail & { neededCents?: number; availableCents?: number });

const REFUSALS: Record<string, [number, string]> = {
  insufficient: [402, "Not enough Frenz Coin in your wallet."],
  suspended: [403, "Payments are paused on your account. Contact support."],
  restricted: [403, "Payments are paused on your account. Contact support."],
  recovery_due: [403, "Your wallet has an amount to settle first. Contact support."],
  removed: [403, "This creator removed you from their subscribers."],
  already_active: [409, `You're already subscribed. You can renew in the last ${RENEW_WINDOW_DAYS} days of your access.`],
  open: [409, "A card payment for this subscription is still open. Finish it or try again in a few minutes."],
  promotion_exhausted: [409, "This offer has just been fully redeemed. The regular price is still available."],
  promotion_unavailable: [409, "This offer has ended. The regular price is still available."],
  invalid_duration: [400, "Choose 1, 3, 6 or 12 months."],
  invalid: [400, "That request isn't valid."],
};

/** Pay a SUB with coins. `source` 'auto' = the renewal sweep (the ledger row says "renewed"). */
export async function paySubWithCoins(input: { subscriberId: string; creatorId: string; months?: number; promotionId?: string | null; source?: "member" | "auto" }): Promise<CoinSubPay> {
  if (EXCLUSIVE_NEVER_FROM_COIN) return fail(409, "exclusive_not_from_coin", EXCLUSIVE_COIN_MESSAGE);
  const coin = (await getLandingSettings()).frenzCoin;
  if (!coin.enabled) return fail(503, "wallet_off", "Paying from the wallet isn't available right now.");
  const plan = await subPurchasePlan(input);
  if (!plan.ok) return fail(plan.status, plan.reason ?? "refused", plan.error);
  const { cfg, choice, charge } = plan;
  const reference = `frenz_sub_fc_${randomUUID()}`;
  const { data, error } = await createAdminClient().rpc("pay_sub_with_coins", {
    p_subscriber: input.subscriberId, p_creator: input.creatorId, p_reference: reference,
    p_price_cents: charge.priceCents, p_fee_cents: charge.feeCents, p_total_cents: charge.totalCents, p_fee_bp: charge.feeBp,
    p_period_days: choice.periodDays, p_hold_days: cfg.holdDays, p_months: choice.months, p_promotion: choice.promotionId, p_source: input.source ?? "member", p_renew_window_days: RENEW_WINDOW_DAYS,
  });
  if (error) {
    if (MISSING(error.message)) return fail(503, "not_available", "Paying from the wallet arrives with the next update.");
    console.error("[sub/wallet] pay failed", { code: error.code });
    return fail(503, "error", "Couldn't take the payment. Nothing was charged.");
  }
  const r = (data ?? {}) as { ok?: boolean; reason?: string; period_end?: string; balance?: number; available?: number; needed?: number };
  if (!r.ok) {
    const [status, msg] = REFUSALS[r.reason ?? ""] ?? [409, "Couldn't take the payment. Nothing was charged."];
    return { ...fail(status, r.reason ?? "refused", msg), ...(r.reason === "insufficient" ? { neededCents: Number(r.needed ?? charge.totalCents), availableCents: Number(r.available ?? 0) } : {}) };
  }
  return { ok: true, periodEnd: r.period_end ?? null, balanceCents: Number(r.balance ?? 0), totalCents: charge.totalCents };
}

/* ── the member's switch ──────────────────────────────────────────────────────────────────────────────────── */

export async function setSubAutoRenew(userId: string, creatorId: string, enabled: boolean): Promise<{ ok: true } | Fail> {
  // switching it OFF is always allowed; switching it on is not, Exclusive never renews from coins
  if (enabled && EXCLUSIVE_NEVER_FROM_COIN) return fail(409, "exclusive_not_from_coin", EXCLUSIVE_COIN_MESSAGE);
  const { error } = await createAdminClient().from("coin_autorenewals").upsert({ user_id: userId, kind: "sub", target: creatorId, enabled, updated_at: new Date().toISOString() }, { onConflict: "user_id,kind,target" });
  if (error) return MISSING(error.message) ? fail(503, "not_available", "Renewing from the wallet arrives with the next update.") : fail(500, "error", "Couldn't save that. Try again.");
  return { ok: true };
}

/** Which of the member's Exclusive subscriptions renew from the wallet (creator ids). Empty on any error. */
export async function subAutoRenewals(userId: string): Promise<Set<string>> {
  const { data, error } = await createAdminClient().from("coin_autorenewals").select("target").eq("user_id", userId).eq("kind", "sub").eq("enabled", true);
  if (error) return new Set();
  return new Set(((data ?? []) as { target: string }[]).map((r) => r.target));
}

/* ── the sweep ────────────────────────────────────────────────────────────────────────────────────────────── */

/** How close to the end a renewal is attempted, and how long after it ended the sweep still tries. */
const RENEW_BEFORE_MS = 24 * 3_600_000;
const RENEW_GRACE_MS = 2 * 86_400_000;

export async function sweepCoinSubRenewals(opts: { limit?: number; budgetMs?: number } = {}): Promise<{ checked: number; renewed: number; failedNotified: number } | { error: string }> {
  const started = Date.now();
  const db = createAdminClient();
  const now = Date.now();
  const { data: due, error } = await db
    .from("creator_memberships")
    .select("creator_id, member_id, period_end, status, billing")
    .eq("billing", "sub")
    // a member who cancelled at the period's end is never charged again
    .is("cancel_period", null)
    .in("status", ["active", "lapsed", "ended"])
    .gte("period_end", new Date(now - RENEW_GRACE_MS).toISOString())
    .lte("period_end", new Date(now + RENEW_BEFORE_MS).toISOString())
    .limit(Math.min(500, (opts.limit ?? 50) * 4));
  if (error) return { error: "memberships unreadable" };
  const rows = (due ?? []) as { creator_id: string; member_id: string; period_end: string }[];
  if (!rows.length) return { checked: 0, renewed: 0, failedNotified: 0 };
  const { data: on, error: e2 } = await db.from("coin_autorenewals").select("user_id, target, failure_notified_for").eq("kind", "sub").eq("enabled", true).in("user_id", [...new Set(rows.map((r) => r.member_id))]);
  if (e2) return MISSING(e2.message) ? { checked: 0, renewed: 0, failedNotified: 0 } : { error: "auto-renewals unreadable" };
  const wants = new Map(((on ?? []) as { user_id: string; target: string; failure_notified_for: string | null }[]).map((r) => [`${r.user_id}:${r.target}`, r.failure_notified_for]));
  const out = { checked: 0, renewed: 0, failedNotified: 0 };
  for (const m of rows) {
    if (out.checked >= (opts.limit ?? 50) || Date.now() - started > (opts.budgetMs ?? 20_000)) break;
    const key = `${m.member_id}:${m.creator_id}`;
    if (!wants.has(key)) continue;
    out.checked += 1;
    if (EXCLUSIVE_NEVER_FROM_COIN) {
      // the switch is turned off first (a failed write tells nobody and the next run tries again), then ONE notice
      const off = await db.from("coin_autorenewals").update({ enabled: false, failure_notified_for: m.period_end, updated_at: new Date().toISOString() }).eq("user_id", m.member_id).eq("kind", "sub").eq("target", m.creator_id).eq("enabled", true).select("user_id");
      if (off.error || !(off.data ?? []).length) continue;
      out.failedNotified += 1;
      const name = await creatorName(m.creator_id);
      await tellRetired(m.member_id, m.creator_id, `Renew ${name} on the website`, `Exclusive Sub no longer renews from Frenz Coin. Your access to ${name} stays until it ends; to keep it, renew on the Frenz website with BACHs.`);
      continue;
    }
    const paid = await paySubWithCoins({ subscriberId: m.member_id, creatorId: m.creator_id, months: 1, source: "auto" });
    const name = await creatorName(m.creator_id);
    if (paid.ok) {
      out.renewed += 1;
      await db.from("coin_autorenewals").update({ last_renewed_at: new Date().toISOString(), failure_notified_for: null, updated_at: new Date().toISOString() }).eq("user_id", m.member_id).eq("kind", "sub").eq("target", m.creator_id);
      await tell(m.member_id, m.creator_id, `Renewed: ${name}`, `Your subscription to ${name} renewed from your wallet (${usd(paid.totalCents)}).`, false);
      continue;
    }
    if (paid.reason === "already_active") continue; // someone renewed it meanwhile
    // tell them ONCE for this period; the sweep keeps trying quietly until the grace runs out
    if (wants.get(key) === m.period_end) continue;
    // recorded BEFORE the message: a failed write sends nothing (the cron never overlaps itself — one run at a time)
    const claimed = await db.from("coin_autorenewals").update({ failure_notified_for: m.period_end, updated_at: new Date().toISOString() }).eq("user_id", m.member_id).eq("kind", "sub").eq("target", m.creator_id).select("user_id");
    if (claimed.error || !(claimed.data ?? []).length) continue;
    out.failedNotified += 1;
    const why =
      paid.reason === "insufficient"
        ? `Your wallet has ${usd(paid.availableCents ?? 0)}, and the renewal is ${usd(paid.neededCents ?? 0)}. Top up your wallet before your access ends and we'll renew it automatically.`
        : `${paid.error} We'll keep your access until it ends.`;
    await tell(m.member_id, m.creator_id, `Couldn't renew ${name}`, why, true);
  }
  return out;
}

async function creatorName(creatorId: string): Promise<string> {
  const { data } = await createAdminClient().from("profiles").select("handle, display_name").eq("id", creatorId).maybeSingle();
  const p = data as { handle?: string | null; display_name?: string | null } | null;
  return (p?.display_name || (p?.handle ? `@${p.handle}` : "a creator")).slice(0, 60);
}

async function tell(memberId: string, creatorId: string, title: string, body: string, failed: boolean): Promise<void> {
  await Promise.allSettled([
    sendSmartPush(memberId, { title, body, genericBody: "A subscription update", url: failed ? "/wallet/deposit" : "/account/subscriptions", tag: `sub-wallet-renew:${creatorId}`, actorId: creatorId }, failed ? "high" : "low", categoryForType("renewal_reminder"), { type: "renewal_reminder", actorId: null }),
    emailMember(memberId, { subject: title, heading: title, intro: body, ctaLabel: failed ? "Top up your wallet" : "Manage subscriptions", ctaPath: failed ? "/wallet/deposit" : "/account/subscriptions" }, "subscription_renewal"),
  ]);
}

/** The one notice for a member whose Exclusive renewed from coins: renew on the website (no wallet top-up prompt). */
async function tellRetired(memberId: string, creatorId: string, title: string, body: string): Promise<void> {
  await Promise.allSettled([
    sendSmartPush(memberId, { title, body, genericBody: "A subscription update", url: "/account/subscriptions", tag: `sub-wallet-renew:${creatorId}`, actorId: creatorId }, "high", categoryForType("renewal_reminder"), { type: "renewal_reminder", actorId: null }),
    emailMember(memberId, { subject: title, heading: title, intro: body, ctaLabel: "Manage subscriptions", ctaPath: "/account/subscriptions" }, "subscription_renewal"),
  ]);
}
