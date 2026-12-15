import { createAdminClient } from "@/lib/supabase/admin";

import { isPromoActiveNow } from "./promo";
import type { BillingPlan } from "./types";

const hasSupabase =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL &&
  !!process.env.SUPABASE_SERVICE_ROLE_KEY;

/**
 * A user's effective plan. Anonymous or unknown users are always "free" —
 * EXCEPT while a site-wide promo is active (lib/monetization/promo.ts),
 * which bumps a real "free" resolution up to "pro" for everyone. It never
 * touches an already-paying subscriber: a genuine "pro" or "business" plan
 * is returned as-is, so the promo can only ever hand out Pro, never take
 * away or downgrade a plan someone is actually paying for.
 */
export async function getUserPlan(userId: string | null | undefined): Promise<BillingPlan> {
  const resolved = await resolveSubscriptionPlan(userId);
  if (resolved === "free" && (await isPromoActiveNow())) return "pro";
  return resolved;
}

/**
 * A Flutterwave site plan (2026-10-23) is PERIOD-based: it counts only inside its paid period plus the 3-day renewal
 * grace (lib/ai/credits/flutterwave-plans.ts). A Paystack row is driven by its own lifecycle events, as before.
 */
/**
 * Pro free trial: NO grace after the trial's end (owner, 2026-12-10: "I never told you to give any day grace ... not even
 * for 1 minute"). The card is charged the minute the trial ends (per-minute cron, app/api/cron/pro-trial-charge): paid →
 * an ordinary Paystack Pro row; declined → Free at once, the card retried for 7 days (0345).
 */
export const TRIAL_CONVERSION_GRACE_MS = 0;

/** The providers this resolver knows. Any other value never grants Pro (Phase 1 audit: it used to grant it forever). */
export const KNOWN_PLAN_PROVIDERS = ["paystack", "manual", "flutterwave", "wallet", "paystack_trial", "korapay", "bachs"] as const;

export function flutterwaveSitePlanCurrent(row: { provider?: string | null; current_period_end?: string | null; cancel_at_period_end?: boolean | null }, now = Date.now()): boolean {
  /*
    A Pro free trial (provider paystack_trial) is DATE-BOUND, always: Pro to its end (+ the conversion grace while it is
    not cancelled), never longer — a missed webhook or a stopped sweep can never leave an expired trial entitled.
  */
  if (row.provider === "paystack_trial") {
    const end = row.current_period_end ? Date.parse(row.current_period_end) : NaN;
    if (!Number.isFinite(end)) return false;
    return now <= end + (row.cancel_at_period_end ? 0 : TRIAL_CONVERSION_GRACE_MS);
  }
  /*
    Paystack is lifecycle-driven — EXCEPT a plan marked to end at its period (not renewing, or a subscription Paystack
    disabled after a transfer payment, 2026-11-28): it counts exactly to its paid-through date, then lapses.
  */
  if (row.provider === "paystack") {
    /*
      A renewing card subscription stays lifecycle-driven (Paystack's own disable / failed-payment events end it): older
      rows can carry a stale date from before every renewal recorded one, and judging them by it would drop paying
      members. A plan SET TO END (not renewing, or disabled after a transfer — sync.ts, 2026-11-28) counts exactly to
      its paid-through date.
    */
    if (!row.cancel_at_period_end || !row.current_period_end) return true;
    const paidThrough = Date.parse(row.current_period_end);
    return !Number.isFinite(paidThrough) || now <= paidThrough;
  }
  // a manual admin grant is one month (2026-11-28); an older grant with no date keeps going
  if (row.provider === "manual") {
    if (!row.current_period_end) return true;
    const until = Date.parse(row.current_period_end);
    return !Number.isFinite(until) || now <= until;
  }
  /*
    🔴 An UNKNOWN provider no longer grants Pro (Phase 4B, owner-approved — the Phase 1 audit found this line returned true,
    i.e. Pro forever, for any provider value nobody handles). Checked live 2026-11-30: every subscriptions row is paystack,
    manual or wallet, so no paying member is affected. A new rail must be added to KNOWN_PLAN_PROVIDERS with its own rule.
  */
  if (row.provider !== "flutterwave" && row.provider !== "wallet" && row.provider !== "korapay" && row.provider !== "bachs") return false;
  const end = row.current_period_end ? Date.parse(row.current_period_end) : NaN;
  if (!Number.isFinite(end)) return false;
  // 0321: a Frenz Coin wallet plan is one paid period, exactly — the wallet sweep buys the next one, or it ends
  if (row.provider === "wallet") return now <= end;
  // 2026-12-11: a Korapay or Bachs month (Africa) is one paid period, exactly — it never renews (expire_wallet_plans closes it, 0346/0349)
  if (row.provider === "korapay" || row.provider === "bachs") return now <= end;
  // Part 3.3: cancelled → paid access to the paid-through time exactly (no renewal is coming, so no renewal grace)
  return now <= end + (row.cancel_at_period_end ? 0 : 3 * 86_400_000);
}

/**
 * Whether a subscriptions row entitles its member right now — status active or trialing AND its provider's own rule.
 * The one rule: getUserPlan and the Pro trial's eligibility check (lib/trial/engine.ts) both use it.
 */
export function subscriptionRowCurrent(row: { status?: string | null; provider?: string | null; current_period_end?: string | null; cancel_at_period_end?: boolean | null }, now = Date.now()): boolean {
  return (row.status === "active" || row.status === "trialing") && flutterwaveSitePlanCurrent(row, now);
}

/** The REAL plan from the `subscriptions` table, ignoring any promo. */
async function resolveSubscriptionPlan(userId: string | null | undefined): Promise<BillingPlan> {
  if (!userId || !hasSupabase) return "free";
  try {
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("subscriptions")
      .select("plan, status, provider, current_period_end, cancel_at_period_end")
      .eq("user_id", userId)
      .maybeSingle();
    if (!data) return "free";
    // a Flutterwave plan is period-based: it counts only inside the paid period plus the 3-day renewal grace
    if (subscriptionRowCurrent(data)) return (data.plan as BillingPlan) ?? "free";
    return "free";
  } catch {
    return "free";
  }
}

export function planRank(plan: BillingPlan): number {
  return plan === "business" ? 2 : plan === "pro" ? 1 : 0;
}

export interface PlanLimits {
  ads: boolean;
  dailyDownloads: number;
  batch: boolean;
  apiAccess: boolean;
  apiDailyLimit: number;
  /** Private History (0354) storage, in bytes; null = no cap. Free: 1 GB (owner, 2026-12-15). */
  privateStorageBytes: number | null;
}

/**
 * Default plan entitlements. The numeric caps (`dailyDownloads`,
 * `apiDailyLimit`) can be overridden per-plan by an admin via the dashboard;
 * overrides live in the `settings` table under key `plan_limits`. Use
 * `getPlanLimits()` to read the effective (override-aware) values.
 */
/*
  free.dailyDownloads: 30 → 150 (2026-08-09).

  30 was set before batch downloading existed, and a batch is what this product
  now produces constantly: ONE Snapchat story is up to a dozen separate files,
  each spending its own unit. Three stories exhausted an anonymous visitor's
  entire day — on a site whose headline promise is "100% free, no sign up" —
  and the refusal arrives as a bare "Download failed" with an hour-long
  Retry-After, which reads as the site being broken rather than as a limit.

  This is a MONETIZATION lever, not a technical constant, and it is the one
  number here that is a judgement call rather than a fix: the admin dashboard
  overrides it (`settings.plan_limits`), so it can be tuned in seconds without
  a deploy if 150 turns out to be too generous.
*/
export const DEFAULT_PLAN_LIMITS: Record<BillingPlan, PlanLimits> = {
  free: { ads: true, dailyDownloads: 150, batch: false, apiAccess: true, apiDailyLimit: 50, privateStorageBytes: 1024 ** 3 },
  pro: { ads: false, dailyDownloads: 1000, batch: true, apiAccess: true, apiDailyLimit: 500, privateStorageBytes: null },
  business: { ads: false, dailyDownloads: 10000, batch: true, apiAccess: true, apiDailyLimit: 50000, privateStorageBytes: null },
};

const PLANS: BillingPlan[] = ["free", "pro", "business"];

/** The two admin-editable caps per plan. */
export interface EditableLimits {
  dailyDownloads: number;
  apiDailyLimit: number;
}

function mergeLimits(
  overrides: Partial<Record<BillingPlan, Partial<PlanLimits>>> | null,
): Record<BillingPlan, PlanLimits> {
  const out = {} as Record<BillingPlan, PlanLimits>;
  for (const plan of PLANS) {
    out[plan] = { ...DEFAULT_PLAN_LIMITS[plan], ...(overrides?.[plan] ?? {}) };
  }
  return out;
}

// Short in-process cache so the hot paths (every API call / download) don't hit
// the DB each time. Admin edits bust this instance's cache immediately and
// propagate to other serverless instances within the TTL.
const LIMITS_TTL_MS = 60_000;
let limitsCache: { at: number; value: Record<BillingPlan, PlanLimits> } | null = null;

/** Effective plan limits — defaults with any admin overrides applied. */
export async function getPlanLimits(): Promise<Record<BillingPlan, PlanLimits>> {
  if (limitsCache && Date.now() - limitsCache.at < LIMITS_TTL_MS) {
    return limitsCache.value;
  }
  if (!hasSupabase) return DEFAULT_PLAN_LIMITS;
  try {
    const db = createAdminClient();
    const { data } = await db
      .from("settings")
      .select("value")
      .eq("key", "plan_limits")
      .maybeSingle();
    const merged = mergeLimits(
      (data?.value ?? null) as Partial<Record<BillingPlan, Partial<PlanLimits>>> | null,
    );
    limitsCache = { at: Date.now(), value: merged };
    return merged;
  } catch {
    return DEFAULT_PLAN_LIMITS;
  }
}

/** Admin: persist the editable caps for every plan. */
export async function setPlanLimits(
  limits: Record<BillingPlan, EditableLimits>,
): Promise<void> {
  const db = createAdminClient();
  await db.from("settings").upsert({ key: "plan_limits", value: limits }, { onConflict: "key" });
  limitsCache = null; // bust this instance immediately
}
