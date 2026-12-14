import "server-only";

import { getBachsBalances, type BachsBalance } from "@/lib/bachs/client";
import { bachsEnabled } from "@/lib/bachs/config";
import { supplierFinance, type SupplierFinance } from "@/lib/store/admin";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Admin → Digital Services → Financial overview (owner spec Phase 10). Four ledgers that are NEVER added together:
 *
 *   A/B  Bachs merchant balances (pending / available per currency) — read from GET /v1/balances, kept as a snapshot
 *        with its time. "Refresh" asks Bachs again. Collections, payouts and a settlement history have no documented
 *        list endpoint (docs read 2026-12-14), so they come from OUR records (deposits Bachs paid us) or not at all.
 *   C    customer wallet liabilities — the sum of every Frenz Coin balance (what FrenzSave owes members).
 *   D/E  supplier prepaid balances (supplier API readings) and funding records (admin-entered, verified or not).
 *   F    marketplace sales and costs — delivered orders, at the supplier cost recorded on each order.
 *
 * Payment fees and FX costs are not in any record we hold (Bachs's fee per collection is not in its documented
 * webhook or checkout payloads), so they are reported as not recorded, and net contribution says it excludes them.
 */
export interface FinanceOverview {
  bachs: { configured: boolean; balances: (BachsBalance & { at: string })[]; pendingSettlementsByDay: unknown; error: string | null; live: boolean };
  wallet: { liabilitiesCents: number; pendingCents: number; wallets: number };
  deposits: { provider: string; currency: string; count: number; creditedCents: number; paidMinor: number; last30Cents: number }[];
  store: { deliveredCount: number; grossSalesCents: number; supplierCostUsdCents: number; costUnknownCount: number; reservedCount: number; reservedCents: number; refundedCount: number; refundedCents: number; reviewCount: number };
  marketplace: { grossProfitCents: number; paymentFeesCents: null; fxCostsCents: null; netContributionCents: number; note: string };
  suppliers: SupplierFinance[];
  at: string;
}

async function latestBachsSnapshot(): Promise<(BachsBalance & { at: string })[]> {
  const { data } = await createAdminClient().from("bachs_balance_snapshots").select("currency, available_minor, pending_minor, reserve_minor, taken_at").order("taken_at", { ascending: false }).limit(20);
  const seen = new Set<string>();
  const out: (BachsBalance & { at: string })[] = [];
  for (const r of (data ?? []) as { currency: string; available_minor: number; pending_minor: number; reserve_minor: number; taken_at: string }[]) {
    if (seen.has(r.currency)) continue;
    seen.add(r.currency);
    out.push({ currency: r.currency, availableMinor: Number(r.available_minor), pendingMinor: Number(r.pending_minor), reserveMinor: Number(r.reserve_minor), at: r.taken_at });
  }
  return out;
}

export async function financeOverview(opts: { refreshBachs?: boolean } = {}): Promise<FinanceOverview | null> {
  const db = createAdminClient();
  const { data, error } = await db.rpc("store_finance_totals");
  if (error || !data) return null;
  const t = data as {
    wallet: { liabilities_cents: number; pending_cents: number; wallets: number };
    deposits: { provider: string; currency: string; count: number; credited_cents: number; paid_minor: number; last30_cents: number | null }[];
    store: Record<string, number>;
    at: string;
  };

  let bachs: FinanceOverview["bachs"] = { configured: bachsEnabled(), balances: [], pendingSettlementsByDay: null, error: null, live: false };
  if (opts.refreshBachs && bachs.configured) {
    try {
      const live = await getBachsBalances();
      const at = new Date().toISOString();
      if (live.balances.length) await db.from("bachs_balance_snapshots").insert(live.balances.map((b) => ({ currency: b.currency, available_minor: b.availableMinor, pending_minor: b.pendingMinor, reserve_minor: b.reserveMinor, taken_at: at })));
      bachs = { ...bachs, balances: live.balances.map((b) => ({ ...b, at })), pendingSettlementsByDay: live.pendingSettlementsByDay, live: true };
    } catch (e) {
      bachs = { ...bachs, error: e instanceof Error ? e.message.slice(0, 160) : "Bachs did not answer." };
    }
  }
  if (!bachs.live) bachs = { ...bachs, balances: await latestBachsSnapshot() };

  const s = t.store;
  const gross = Number(s.gross_sales_cents ?? 0);
  const cost = Number(s.supplier_cost_usd_cents ?? 0);
  return {
    bachs,
    wallet: { liabilitiesCents: Number(t.wallet.liabilities_cents), pendingCents: Number(t.wallet.pending_cents), wallets: Number(t.wallet.wallets) },
    deposits: (t.deposits ?? []).map((d) => ({ provider: d.provider, currency: d.currency, count: Number(d.count), creditedCents: Number(d.credited_cents), paidMinor: Number(d.paid_minor), last30Cents: Number(d.last30_cents ?? 0) })),
    store: {
      deliveredCount: Number(s.delivered_count ?? 0),
      grossSalesCents: gross,
      supplierCostUsdCents: cost,
      costUnknownCount: Number(s.cost_unknown_count ?? 0),
      reservedCount: Number(s.reserved_count ?? 0),
      reservedCents: Number(s.reserved_cents ?? 0),
      refundedCount: Number(s.refunded_count ?? 0),
      refundedCents: Number(s.refunded_cents ?? 0),
      reviewCount: Number(s.review_count ?? 0),
    },
    marketplace: {
      grossProfitCents: gross - cost,
      paymentFeesCents: null,
      fxCostsCents: null,
      netContributionCents: gross - cost,
      note: Number(s.cost_unknown_count ?? 0) > 0 ? `Excludes payment fees and FX costs (not in any record). ${s.cost_unknown_count} delivered order(s) have no USD cost recorded, so profit is overstated by their cost.` : "Excludes payment fees and FX costs (not in any record).",
    },
    suppliers: await supplierFinance(),
    at: t.at,
  };
}
