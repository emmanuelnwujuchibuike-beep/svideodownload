import { aggregateCollected, type CollectedRevenue } from "@/lib/monetization/collected-revenue";
import { createAdminClient } from "@/lib/supabase/admin";

import { AD_ZONES } from "./ad-schema";
import { getPricing } from "./pricing";

const hasSupabase =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL &&
  !!process.env.SUPABASE_SERVICE_ROLE_KEY;

/**
 * Parse an admin-entered display price into a number and a currency symbol.
 *
 * ── Why MRR is derived from the ADMIN price, not an env var ───────────────────
 *
 * This used to read `MONETIZATION_MRR_PRO` / `MONETIZATION_MRR_BUSINESS`,
 * defaulting to 4.99 and 9.99. Those are unrelated to the prices an operator
 * actually sets on the pricing screen, so the dashboard reported an MRR built
 * from numbers nobody had chosen — a confident figure with no relationship to
 * the business. Changing the price in the admin moved the /pricing page and
 * left the revenue number untouched.
 *
 * The stored price is a display string ("$4.99", "₦2,500", "4.99/mo"), because
 * that is what the pricing screen needs. So it is parsed rather than assumed:
 * the currency is whatever non-numeric prefix the operator typed, and grouping
 * separators are stripped before `Number`.
 *
 * Returns `null` for anything unparseable rather than guessing. A price of
 * "contact us" is a real thing to write on a pricing page, and inventing a
 * number for it is exactly the fabrication this codebase refuses elsewhere.
 */
export function parsePrice(display: string): { amount: number; currency: string } | null {
  const trimmed = display.trim();
  // Currency = the leading run of non-digit, non-separator characters.
  const currency = trimmed.match(/^[^\d.,\s]+/)?.[0] ?? "";
  /*
    Strip thousands separators, keep the decimal point. Handles "2,500" and
    "2.500,00" is deliberately NOT handled — a comma decimal would need a locale
    this record does not carry, and silently reading "2,50" as 250 is worse than
    declining to report.
  */
  const numeric = trimmed.slice(currency.length).replace(/[^\d.]/g, "");
  if (!numeric) return null;
  const amount = Number(numeric);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return { amount, currency };
}

const sinceIso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
const startOfTodayIso = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
};

export interface Subscriber {
  email: string;
  plan: string;
  status: string;
  provider: string;
  /** Name and @username from the profile, where set. */
  name: string | null;
  username: string | null;
  /** When the current paid plan began (0364); null = before that was recorded. */
  startedAt: string | null;
  /** When the paid time runs out; null = a manual grant with no end date. */
  periodEnd: string | null;
  /** True: ends at periodEnd. False with a card/App Store provider: renews then. */
  cancelAtPeriodEnd: boolean;
  /** The last change to the row (a renewal, a grant, a webhook). */
  updatedAt: string | null;
  /** The recurring price on the subscription contract, where the provider gave one. */
  contract: { amountMinor: number; currency: string; interval: string | null } | null;
  /** Card renewals recorded for this member (plan_renewals) and the latest one. */
  renewals: number;
  lastRenewalAt: string | null;
}

/** Active/trialing subscribers with their email — for the admin members list. */
export async function fetchSubscribers(): Promise<Subscriber[]> {
  if (!hasSupabase) return [];
  try {
    const db = createAdminClient();
    const { data: subs } = await db
      .from("subscriptions")
      .select("user_id, plan, status, provider, updated_at, started_at, current_period_end, cancel_at_period_end, contract_amount_minor, contract_currency, contract_interval")
      .in("status", ["active", "trialing"])
      .order("updated_at", { ascending: false })
      .limit(100);
    if (!subs?.length) return [];
    const ids = subs.map((s) => s.user_id as string);
    const [{ data: profs }, renewalRows] = await Promise.all([
      db.from("profiles").select("id, email, display_name, handle").in("id", ids),
      // non-critical detail: the list still shows without it
      db.from("plan_renewals").select("user_id, created_at").in("user_id", ids).then((r) => r.data ?? [], () => []),
    ]);
    const profById = new Map((profs ?? []).map((p) => [p.id as string, p]));
    const renewalsById = new Map<string, { n: number; last: string | null }>();
    for (const r of renewalRows as { user_id: string; created_at: string }[]) {
      const cur = renewalsById.get(r.user_id) ?? { n: 0, last: null };
      renewalsById.set(r.user_id, { n: cur.n + 1, last: !cur.last || r.created_at > cur.last ? r.created_at : cur.last });
    }
    return subs.map((s) => {
      const prof = profById.get(s.user_id as string);
      const renew = renewalsById.get(s.user_id as string);
      return {
        email: (prof?.email as string | undefined) ?? (s.user_id as string),
        plan: s.plan as string,
        status: s.status as string,
        provider: (s.provider as string) ?? "—",
        name: (prof?.display_name as string | null | undefined) ?? null,
        username: (prof?.handle as string | null | undefined) ?? null,
        startedAt: (s.started_at as string | null) ?? null,
        periodEnd: (s.current_period_end as string | null) ?? null,
        cancelAtPeriodEnd: s.cancel_at_period_end === true,
        updatedAt: (s.updated_at as string | null) ?? null,
        contract:
          s.contract_amount_minor != null && s.contract_currency
            ? { amountMinor: Number(s.contract_amount_minor), currency: s.contract_currency as string, interval: (s.contract_interval as string | null) ?? null }
            : null,
        renewals: renew?.n ?? 0,
        lastRenewalAt: renew?.last ?? null,
      };
    });
  } catch {
    return [];
  }
}

export interface RevenueStats {
  currency: string;
  mrr: number;
  /**
   * False when a configured price could not be read as a number, so the caller
   * can say "priced in the admin as X" instead of printing a total that quietly
   * treats that plan as free. Without this the dashboard would under-report and
   * look precise while doing it.
   */
  mrrComplete: boolean;
  /** The prices MRR was actually computed from, as the operator entered them. */
  prices: { pro: string; business: string };
  subscribers: { pro: number; business: number; total: number };
  ads: { impressionsToday: number; clicksToday: number; impr7d: number; clicks7d: number; ctr: number };
  affiliate: { clicksToday: number; clicks7d: number };
  api: { callsToday: number; calls7d: number; activeKeys: number };
  /** 2026-10-10: money that actually arrived — funding, AI subscriptions, advertisers (lib/monetization/collected-revenue.ts) */
  collected: CollectedRevenue | null;
}

/** Successful payments, newest first, in pages — one table every rail settles into. */
async function loadCollected(s: ReturnType<typeof createAdminClient>, now: number): Promise<CollectedRevenue | null> {
  try {
    const rows: { amount_cents: number; currency: string; purpose: string | null; created_at: string }[] = [];
    for (let from = 0; from < 50_000; from += 1000) {
      const { data, error } = await s
        .from("ai_topup_attempts")
        .select("amount_cents, currency, purpose, created_at")
        .eq("status", "success")
        .order("created_at", { ascending: false })
        .range(from, from + 999);
      if (error) return null;
      rows.push(...((data ?? []) as typeof rows));
      if ((data ?? []).length < 1000) break;
    }
    return aggregateCollected(rows, now);
  } catch {
    return null;
  }
}

/*
  The zone list is imported, not restated.

  This file had a third hand-maintained copy (after `/api/ads` and `/api/track`),
  and its effect was the most misleading of the three: the dashboard iterates
  THIS list to build per-zone stats, so a placement missing from it is absent
  from the report entirely — not shown as zero, simply not shown. An operator
  reading the table would have no way to tell that a live, earning placement was
  missing from it.
*/

export interface MonetizationAnalytics {
  totals: { affiliateClicks7d: number; adClicks7d: number; adImpressions7d: number; ctr: number };
  adZones: { zone: string; impressions: number; clicks: number; ctr: number }[];
  topAffiliates: { id: string; name: string; clicks: number }[];
}

/**
 * Click/impression analytics for the admin dashboard: per-zone ad CTR (7d) and
 * top-performing affiliates (30d). Admin-only; runs on the dynamic /admin page.
 */
export async function fetchMonetizationAnalytics(): Promise<MonetizationAnalytics | null> {
  if (!hasSupabase) return null;
  try {
    const s = createAdminClient();
    const week = sinceIso(7 * 864e5);
    const month = sinceIso(30 * 864e5);
    const headCount = (table: string) => s.from(table).select("*", { count: "exact", head: true });

    // Per-zone ad impressions + clicks (7d).
    const zonesToReport = [...AD_ZONES];
    const adZonesRaw = await Promise.all(
      zonesToReport.map(async (zone) => {
        const [impr, clk] = await Promise.all([
          headCount("ad_impressions").eq("zone", zone).gte("created_at", week),
          headCount("ad_clicks").eq("zone", zone).gte("created_at", week),
        ]);
        const impressions = impr.count ?? 0;
        const clicks = clk.count ?? 0;
        return {
          zone,
          impressions,
          clicks,
          ctr: impressions > 0 ? Math.round((clicks / impressions) * 1000) / 10 : 0,
        };
      }),
    );

    // Top affiliates by clicks (30d) — bounded to the first 30 offers.
    const { data: offers } = await s.from("affiliate_offers").select("id, name").limit(30);
    const topRaw = await Promise.all(
      (offers ?? []).map(async (o) => {
        const { count } = await headCount("affiliate_clicks")
          .eq("offer_id", o.id as string)
          .gte("created_at", month);
        return { id: o.id as string, name: o.name as string, clicks: count ?? 0 };
      }),
    );

    const [affTot, adClkTot, adImprTot] = await Promise.all([
      headCount("affiliate_clicks").gte("created_at", week),
      headCount("ad_clicks").gte("created_at", week),
      headCount("ad_impressions").gte("created_at", week),
    ]);
    const adImpr = adImprTot.count ?? 0;
    const adClk = adClkTot.count ?? 0;

    return {
      totals: {
        affiliateClicks7d: affTot.count ?? 0,
        adClicks7d: adClk,
        adImpressions7d: adImpr,
        ctr: adImpr > 0 ? Math.round((adClk / adImpr) * 1000) / 10 : 0,
      },
      adZones: adZonesRaw.filter((z) => z.impressions > 0 || z.clicks > 0),
      topAffiliates: topRaw.filter((t) => t.clicks > 0).sort((a, b) => b.clicks - a.clicks).slice(0, 8),
    };
  } catch {
    return null;
  }
}

/** Aggregates monetization metrics for the admin dashboard. */
export async function fetchRevenueStats(): Promise<RevenueStats | null> {
  if (!hasSupabase) return null;
  try {
    const s = createAdminClient();
    const today = startOfTodayIso();
    const week = sinceIso(7 * 864e5);
    const head = (table: string) => s.from(table).select("*", { count: "exact", head: true });

    const [
      proCount,
      bizCount,
      imprToday,
      clicksToday,
      impr7d,
      clicks7d,
      affToday,
      aff7d,
      apiToday,
      api7d,
      keys,
    ] = await Promise.all([
      head("subscriptions").eq("plan", "pro").in("status", ["active", "trialing"]),
      head("subscriptions").eq("plan", "business").in("status", ["active", "trialing"]),
      head("ad_impressions").gte("created_at", today),
      head("ad_clicks").gte("created_at", today),
      head("ad_impressions").gte("created_at", week),
      head("ad_clicks").gte("created_at", week),
      head("affiliate_clicks").gte("created_at", today),
      head("affiliate_clicks").gte("created_at", week),
      head("api_usage").gte("created_at", today),
      head("api_usage").gte("created_at", week),
      head("api_keys").eq("revoked", false),
    ]);

    const pro = proCount.count ?? 0;
    const business = bizCount.count ?? 0;
    const i7 = impr7d.count ?? 0;
    const c7 = clicks7d.count ?? 0;

    /*
      The prices an operator actually set, read at request time rather than
      captured from the environment at boot — changing them in the admin must
      move this number on the next load.
    */
    const pricing = await getPricing();
    const proPrice = parsePrice(pricing.pro.price);
    const bizPrice = parsePrice(pricing.business.price);

    return {
      // The symbol the operator typed, not a separate env var that could
      // disagree with the price beside it.
      currency: proPrice?.currency || bizPrice?.currency || "",
      mrr:
        Math.round(
          (pro * (proPrice?.amount ?? 0) + business * (bizPrice?.amount ?? 0)) * 100,
        ) / 100,
      mrrComplete: Boolean(proPrice && bizPrice),
      prices: { pro: pricing.pro.price, business: pricing.business.price },
      subscribers: { pro, business, total: pro + business },
      ads: {
        impressionsToday: imprToday.count ?? 0,
        clicksToday: clicksToday.count ?? 0,
        impr7d: i7,
        clicks7d: c7,
        ctr: i7 > 0 ? Math.round((c7 / i7) * 1000) / 10 : 0,
      },
      affiliate: { clicksToday: affToday.count ?? 0, clicks7d: aff7d.count ?? 0 },
      api: { callsToday: apiToday.count ?? 0, calls7d: api7d.count ?? 0, activeKeys: keys.count ?? 0 },
      collected: await loadCollected(s, Date.now()),
    };
  } catch {
    return null;
  }
}
