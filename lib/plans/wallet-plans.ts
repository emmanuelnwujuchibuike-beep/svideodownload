import "server-only";

import { after } from "next/server";

import type { AiPlanId } from "@/lib/ai/credits/config";
import { welcomeAiPlan, welcomeSitePlan } from "@/lib/ai/credits/plan-welcome";
import { emailMember } from "@/lib/email/member-email";
import { getLandingSettings } from "@/lib/landing/settings";
import { getPricing } from "@/lib/monetization/pricing";
import { sendSmartPush } from "@/lib/notifications/smart-delivery";
import { aiPlanShownUsdCents, displayPriceUsdCents } from "@/lib/payments/plan-compat";
import { categoryForType } from "@/lib/social/notifications";
import { APPLE_COINS_MESSAGE, restrictedCoinReason } from "@/lib/coin/pay-with-coins";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  AI PLANS AND PRO / BUSINESS PAID FROM THE FRENZ COIN WALLET — renewed from it (owner, 2026-11-03; migration 0321)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * A wallet plan is ONE paid period (a month, or a year for a yearly AI plan) with provider 'wallet': nothing charges a
 * card and it ends exactly at its end — unless the member switched "renew from my wallet" on, and the 10-minute sweep
 * buys the next period from the wallet in its last day (or up to 2 days after it ended). A short wallet is told ONCE per
 * period by push and email; the sweep keeps trying quietly until the grace runs out.
 *
 * The price is the SERVER's: an AI plan's price only when the AI price list is in US dollars, Pro / Business the /pricing
 * display price only when it is a plain dollar amount (1 FC = $1 — never a guessed conversion). Otherwise the wallet is
 * simply not offered for that plan.
 */

export type WalletPlanTarget = "ai_plan" | "site_plan";
export type SitePlanId = "pro" | "business";
const AI_PLANS: readonly AiPlanId[] = ["ai_pro", "ai_max"];
const SITE_PLANS: readonly SitePlanId[] = ["pro", "business"];
const AUTO_TARGET = "plan"; // one switch per kind: it renews whichever wallet plan the member currently holds
const RENEW_WINDOW_DAYS = 3;
const MISSING = (m: string) => /buy_plan_with_coins|expire_wallet_plans|coin_autorenewals|schema cache|does not exist/i.test(m);
const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
type Fail = { ok: false; status: number; reason: string; error: string };
const fail = (status: number, reason: string, error: string): Fail => ({ ok: false, status, reason, error });

export interface WalletPlanPrices {
  enabled: boolean;
  ai: Record<AiPlanId, number | null>;
  site: Record<SitePlanId, number | null>;
}

/** What each plan costs from the wallet right now, in cents (null = not offered from the wallet). */
export async function walletPlanPrices(): Promise<WalletPlanPrices> {
  const [settings, pricing] = await Promise.all([getLandingSettings(), getPricing().catch(() => null)]);
  const plans = settings.frenzAiPlans;
  const on = settings.frenzCoin.enabled;
  const ai = Object.fromEntries(AI_PLANS.map((id) => [id, on && plans.enabled && plans.plans[id]?.enabled ? aiPlanShownUsdCents(plans.plans[id].priceCents, settings.frenzAiCurrency) : null])) as Record<AiPlanId, number | null>;
  const site = Object.fromEntries(SITE_PLANS.map((id) => [id, on && pricing ? displayPriceUsdCents(pricing[id]?.price) : null])) as Record<SitePlanId, number | null>;
  return { enabled: on, ai, site };
}

async function planFacts(target: WalletPlanTarget, plan: string): Promise<{ cents: number; interval: "monthly" | "yearly"; label: string } | null> {
  const prices = await walletPlanPrices();
  if (target === "ai_plan") {
    if (!AI_PLANS.includes(plan as AiPlanId)) return null;
    const cents = prices.ai[plan as AiPlanId];
    const p = (await getLandingSettings()).frenzAiPlans.plans[plan as AiPlanId];
    return cents && p ? { cents, interval: p.interval === "yearly" ? "yearly" : "monthly", label: `${p.label} · ${p.interval === "yearly" ? "1 year" : "1 month"} from wallet` } : null;
  }
  if (!SITE_PLANS.includes(plan as SitePlanId)) return null;
  const cents = prices.site[plan as SitePlanId];
  return cents ? { cents, interval: "monthly", label: `${plan === "pro" ? "Pro" : "Business"} · 1 month from wallet` } : null;
}

export type WalletPlanBuy = { ok: true; periodEnd: string | null; balanceCents: number; cents: number; renewal: boolean } | (Fail & { neededCents?: number; availableCents?: number });

const REFUSALS: Record<string, [number, string]> = {
  insufficient: [402, "Not enough Frenz Coin in your wallet."],
  already_on_plan: [409, `You're already on this plan or a higher one. You can renew in the last ${RENEW_WINDOW_DAYS} days of it.`],
  card_subscription_active: [409, "You have a card subscription that still renews. Cancel it first, then pay from your wallet."],
  suspended: [403, "Payments are paused on your account. Contact support."],
  restricted: [403, "Payments are paused on your account. Contact support."],
  recovery_due: [403, "Your wallet has an amount to settle first. Contact support."],
  invalid: [400, "That plan isn't valid."],
};

/** Buy one period of a plan with coins. `source` 'auto' = the renewal sweep. */
export async function buyPlanWithCoins(input: { userId: string; target: WalletPlanTarget; plan: string; source?: "member" | "auto"; /** the iPhone app: Apple-bought coins only (0362, Q1) */ inApp?: boolean }): Promise<WalletPlanBuy> {
  const settings = await getLandingSettings();
  if (!settings.frenzCoin.enabled) return fail(503, "wallet_off", "Paying from the wallet isn't available right now.");
  const facts = await planFacts(input.target, input.plan);
  if (!facts) return fail(409, "not_offered", "This plan can't be paid from the wallet right now.");
  const inApp = input.inApp === true && (input.source ?? "member") === "member";
  const { data, error } = inApp
    ? await createAdminClient().rpc("buy_plan_with_coins_ios", { p_user: input.userId, p_target: input.target, p_plan: input.plan, p_cents: facts.cents, p_interval: facts.interval, p_label: facts.label, p_renew_window_days: RENEW_WINDOW_DAYS })
    : await createAdminClient().rpc("buy_plan_with_coins", {
        p_user: input.userId, p_target: input.target, p_plan: input.plan, p_cents: facts.cents, p_interval: facts.interval, p_source: input.source ?? "member", p_label: facts.label, p_renew_window_days: RENEW_WINDOW_DAYS,
      });
  if (error) {
    const restricted = restrictedCoinReason(error.message);
    if (restricted) return fail(402, restricted, restricted === "apple_coins_insufficient" ? APPLE_COINS_MESSAGE : "These coins can't pay for this plan.");
    if (MISSING(error.message)) return fail(503, "not_available", "Paying from the wallet arrives with the next update.");
    console.error("[plans/wallet] buy failed", { code: error.code });
    return fail(503, "error", "Couldn't take the payment. Nothing was charged.");
  }
  const r = (data ?? {}) as { ok?: boolean; reason?: string; period_end?: string; balance?: number; renewal?: boolean; available?: number; needed?: number };
  if (!r.ok) {
    const [status, msg] = REFUSALS[r.reason ?? ""] ?? [409, "Couldn't take the payment. Nothing was charged."];
    return { ...fail(status, r.reason ?? "refused", msg), ...(r.reason === "insufficient" ? { neededCents: Number(r.needed ?? facts.cents), availableCents: Number(r.available ?? 0) } : {}) };
  }
  if (!r.renewal && (input.source ?? "member") === "member") {
    after(() => (input.target === "ai_plan" ? welcomeAiPlan(input.userId, input.plan as AiPlanId, settings.frenzAiPlans) : welcomeSitePlan(input.userId, input.plan as SitePlanId)));
  }
  /*
    Every plan paid from the wallet — a first month or a renewal — is announced to the admins (owner, 2026-11-30: "admin
    no longer receive email or push when a user subscribe"; the 0218 trigger never sees wallet payments). Keyed by the
    purchase's own reference, so it is announced once. Never holds or fails the purchase.
  */
  const ref = (data as { reference?: string } | null)?.reference;
  if (ref) {
    const { queueFundingAlert } = await import("@/lib/admin/funding-alerts");
    await queueFundingAlert({ reference: ref, userId: input.userId, purpose: input.target === "ai_plan" ? "ai_subscription" : "site_subscription", amountMinor: facts.cents, currency: "USD", provider: "wallet", itemId: r.renewal ? `${input.plan} · renewal` : input.plan });
  }
  return { ok: true, periodEnd: r.period_end ?? null, balanceCents: Number(r.balance ?? 0), cents: facts.cents, renewal: r.renewal === true };
}

/* ── the member's switch ──────────────────────────────────────────────────────────────────────────────────── */

export async function setPlanAutoRenew(userId: string, target: WalletPlanTarget, enabled: boolean): Promise<{ ok: true } | Fail> {
  const { error } = await createAdminClient().from("coin_autorenewals").upsert({ user_id: userId, kind: target, target: AUTO_TARGET, enabled, updated_at: new Date().toISOString() }, { onConflict: "user_id,kind,target" });
  if (error) return MISSING(error.message) ? fail(503, "not_available", "Renewing from the wallet arrives with the next update.") : fail(500, "error", "Couldn't save that. Try again.");
  return { ok: true };
}

export async function planAutoRenewals(userId: string): Promise<Record<WalletPlanTarget, boolean>> {
  const { data, error } = await createAdminClient().from("coin_autorenewals").select("kind").eq("user_id", userId).eq("target", AUTO_TARGET).eq("enabled", true).in("kind", ["ai_plan", "site_plan"]);
  const kinds = new Set(error ? [] : ((data ?? []) as { kind: string }[]).map((r) => r.kind));
  return { ai_plan: kinds.has("ai_plan"), site_plan: kinds.has("site_plan") };
}

/* ── the sweeps ───────────────────────────────────────────────────────────────────────────────────────────── */

const RENEW_BEFORE_MS = 24 * 3_600_000;
const RENEW_GRACE_MS = 2 * 86_400_000;

/** Renew the wallet plans whose members switched it on (last day of the period, or up to 2 days after it ended). */
export async function sweepCoinPlanRenewals(opts: { limit?: number; budgetMs?: number } = {}): Promise<{ checked: number; renewed: number; failedNotified: number } | { error: string }> {
  const started = Date.now();
  const db = createAdminClient();
  const now = Date.now();
  const out = { checked: 0, renewed: 0, failedNotified: 0 };
  for (const target of ["ai_plan", "site_plan"] as const) {
    const table = target === "ai_plan" ? "ai_subscriptions" : "subscriptions";
    const { data, error } = await db
      .from(table)
      .select("user_id, plan, current_period_end")
      .eq("provider", "wallet")
      .in("status", ["active", "canceled"])
      .gte("current_period_end", new Date(now - RENEW_GRACE_MS).toISOString())
      .lte("current_period_end", new Date(now + RENEW_BEFORE_MS).toISOString())
      .limit(Math.min(500, (opts.limit ?? 50) * 4));
    if (error) return { error: `${table} unreadable` };
    const rows = (data ?? []) as { user_id: string; plan: string; current_period_end: string }[];
    if (!rows.length) continue;
    const { data: on, error: e2 } = await db.from("coin_autorenewals").select("user_id, failure_notified_for").eq("kind", target).eq("target", AUTO_TARGET).eq("enabled", true).in("user_id", [...new Set(rows.map((r) => r.user_id))]);
    if (e2) {
      if (MISSING(e2.message)) continue;
      return { error: "auto-renewals unreadable" };
    }
    const wants = new Map(((on ?? []) as { user_id: string; failure_notified_for: string | null }[]).map((r) => [r.user_id, r.failure_notified_for]));
    for (const row of rows) {
      if (out.checked >= (opts.limit ?? 50) || Date.now() - started > (opts.budgetMs ?? 20_000)) return out;
      if (!wants.has(row.user_id)) continue;
      out.checked += 1;
      const name = planName(target, row.plan);
      const paid = await buyPlanWithCoins({ userId: row.user_id, target, plan: row.plan, source: "auto" });
      if (paid.ok) {
        out.renewed += 1;
        await db.from("coin_autorenewals").update({ last_renewed_at: new Date().toISOString(), failure_notified_for: null, updated_at: new Date().toISOString() }).eq("user_id", row.user_id).eq("kind", target).eq("target", AUTO_TARGET);
        await tell(row.user_id, target, `Renewed: ${name}`, `Your ${name} plan renewed from your wallet (${usd(paid.cents)}).`, false);
        continue;
      }
      if (paid.reason === "already_on_plan") continue;
      if (wants.get(row.user_id) === row.current_period_end) continue; // already told for this period
      // recorded BEFORE the message: a failed write sends nothing (the cron never overlaps itself)
      const claimed = await db.from("coin_autorenewals").update({ failure_notified_for: row.current_period_end, updated_at: new Date().toISOString() }).eq("user_id", row.user_id).eq("kind", target).eq("target", AUTO_TARGET).select("user_id");
      if (claimed.error || !(claimed.data ?? []).length) continue;
      out.failedNotified += 1;
      const why =
        paid.reason === "insufficient"
          ? `Your wallet has ${usd(paid.availableCents ?? 0)}, and the renewal is ${usd(paid.neededCents ?? 0)}. Top up your wallet before your plan ends and we'll renew it automatically.`
          : `${paid.error} Your plan stays until the end of its period.`;
      await tell(row.user_id, target, `Couldn't renew ${name}`, why, true);
    }
  }
  return out;
}

/** Close wallet plans past their end (and give a site plan's role back) — the SQL re-checks each under its lock. */
export async function expireWalletPlans(): Promise<number> {
  const { data, error } = await createAdminClient().rpc("expire_wallet_plans", { p_limit: 200 });
  return error ? 0 : Number(data ?? 0);
}

function planName(target: WalletPlanTarget, plan: string): string {
  if (target === "site_plan") return plan === "business" ? "Business" : "Pro";
  return plan === "ai_max" ? "AI Max" : "AI Pro";
}

async function tell(userId: string, target: WalletPlanTarget, title: string, body: string, failed: boolean): Promise<void> {
  const manage = target === "ai_plan" ? "/ai/usage" : "/account";
  await Promise.allSettled([
    sendSmartPush(userId, { title, body, genericBody: "A plan update", url: failed ? "/wallet/deposit" : manage, tag: `plan-wallet-renew:${target}` }, failed ? "high" : "low", categoryForType("renewal_reminder"), { type: "renewal_reminder", actorId: null }),
    emailMember(userId, { subject: title, heading: title, intro: body, ctaLabel: failed ? "Top up your wallet" : "Manage your plan", ctaPath: failed ? "/wallet/deposit" : manage }, "subscription_renewal"),
  ]);
}
