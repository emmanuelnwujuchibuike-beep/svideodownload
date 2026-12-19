import "server-only";

import { categoryOfPurpose, coinCategoryLabel, COIN_CATEGORIES, type CoinCategory } from "@/lib/sdk/payments";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Admin → Frenz Coin → Finance (Financial Ecosystem 2.0, Phase 11). One read of `coin_finance_summary()` (0362), shaped
 * for the admin: deposits by funding source (Apple separate), spending by the owner's five categories (Ad Campaign is
 * never Marketplace), refunds, withdrawals, and what is outstanding with the never-withdrawable parts shown apart.
 * Every number is the ledger's; nothing is estimated. Exclusive Sub is a separate system with its own finance page.
 */

export interface CoinFinance {
  outstanding: { balanceCents: number; pendingCents: number; heldCents: number; appleCents: number; promoCents: number; withdrawableCents: number; wallets: number };
  /** all coins credited (deposits + promotional grants), and by source */
  issuedCents: number;
  deposits: { source: string; label: string; count: number; cents: number; last30Cents: number }[];
  /** spending by category, each with the purposes inside it */
  spending: { category: CoinCategory; label: string; cents: number; count: number; appleCents: number; last30Cents: number; purposes: { purpose: string; cents: number; count: number }[] }[];
  spentCents: number;
  refundsCents: number;
  reversalsCents: number;
  appleRefunds: { count: number; revokedCents: number };
  withdrawalsCents: number;
  at: string;
}

const SOURCE_LABELS: Record<string, string> = {
  apple_iap: "Apple in-app purchase",
  bachs: "BACHs",
  korapay: "Korapay",
  paystack: "Paystack",
  flutterwave: "Flutterwave",
  crypto: "Crypto",
  bank_transfer: "Bank transfer",
  promo: "Promotional (Frenz)",
  other: "Other / admin",
};

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0)) || 0;

/** Shape the database answer. Pure, so the test can feed it a fixture. */
export function shapeCoinFinance(raw: Record<string, unknown>): CoinFinance {
  const o = (raw.outstanding ?? {}) as Record<string, unknown>;
  const deposits = ((raw.deposits ?? []) as Record<string, unknown>[]).map((d) => {
    const source = String(d.source ?? "other");
    return { source, label: SOURCE_LABELS[source] ?? source, count: num(d.count), cents: num(d.cents), last30Cents: num(d.last30_cents) };
  });
  const byCat = new Map<CoinCategory, CoinFinance["spending"][number]>(COIN_CATEGORIES.map((c) => [c.id, { category: c.id, label: c.label, cents: 0, count: 0, appleCents: 0, last30Cents: 0, purposes: [] }]));
  for (const s of (raw.spending ?? []) as Record<string, unknown>[]) {
    const purpose = String(s.purpose ?? "other");
    const row = byCat.get(categoryOfPurpose(purpose))!;
    row.cents += num(s.cents);
    row.count += num(s.count);
    row.appleCents += num(s.apple_cents);
    row.last30Cents += num(s.last30_cents);
    row.purposes.push({ purpose, cents: num(s.cents), count: num(s.count) });
  }
  const spending = [...byCat.values()];
  const ar = (raw.apple_refunds ?? {}) as Record<string, unknown>;
  return {
    outstanding: {
      balanceCents: num(o.balance_cents),
      pendingCents: num(o.pending_cents),
      heldCents: num(o.held_cents),
      appleCents: num(o.apple_cents),
      promoCents: num(o.promo_cents),
      withdrawableCents: num(o.withdrawable_cents),
      wallets: num(o.wallets),
    },
    issuedCents: deposits.reduce((a, d) => a + d.cents, 0),
    deposits,
    spending,
    spentCents: spending.reduce((a, s) => a + s.cents, 0),
    refundsCents: num(raw.refunds_cents),
    reversalsCents: num(raw.reversals_cents),
    appleRefunds: { count: num(ar.count), revokedCents: num(ar.revoked_cents) },
    withdrawalsCents: num(raw.withdrawals_cents),
    at: typeof raw.at === "string" ? raw.at : new Date().toISOString(),
  };
}

export async function coinFinance(): Promise<{ ok: true; finance: CoinFinance } | { ok: false; reason: "pending_migration" | "error" }> {
  const { data, error } = await createAdminClient().rpc("coin_finance_summary");
  if (error) {
    if (/coin_finance_summary|does not exist|PGRST202/.test(`${error.code} ${error.message}`)) return { ok: false, reason: "pending_migration" };
    console.error("[coin/finance] summary failed", { code: error.code });
    return { ok: false, reason: "error" };
  }
  return { ok: true, finance: shapeCoinFinance((data ?? {}) as Record<string, unknown>) };
}

export { coinCategoryLabel };
