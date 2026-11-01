/**
 * Exclusive affiliate programme — the admin's settings (`frenzRewards.exclusiveAffiliate`, owner spec + D1–D7,
 * 2026-11-01). Pure and client-safe: the admin panel, the server and the tests share it.
 *
 * 🔴 Mirrors `xaff_config()` in supabase/migrations/0318_exclusive_affiliate_functions.sql — the database applies
 * the rules, this only cleans what the admin saves and shows it. Change both together (config.test.ts pins them).
 *
 * Separate from `frenzRewards.affiliate` (the AI affiliate programme, 0255) — never read or written here.
 */

export const EXCLUSIVE_AFFILIATE_BASES = ["price", "platform_fee", "fixed"] as const;
export type ExclusiveAffiliateBasis = (typeof EXCLUSIVE_AFFILIATE_BASES)[number];
export const isExclusiveAffiliateBasis = (v: unknown): v is ExclusiveAffiliateBasis => typeof v === "string" && (EXCLUSIVE_AFFILIATE_BASES as readonly string[]).includes(v);

export const BASIS_LABEL: Record<ExclusiveAffiliateBasis, string> = {
  price: "Subscription price",
  platform_fee: "Platform fee (the buyer fee)",
  fixed: "Fixed amount per subscription",
};

export interface ExclusiveAffiliateConfig {
  /** programme on: links track and settled purchases earn */
  enabled: boolean;
  /** default rate in basis points (1000 = 10%), for the price and platform_fee bases */
  rateBp: number;
  /** D3: what the rate is taken of — the creator's price_cents by default */
  basis: ExclusiveAffiliateBasis;
  /** the amount for the fixed basis, USD cents */
  fixedCents: number;
  /** D7: false = only the first purchase of a (subscriber, creator) pair earns */
  subsequentPurchases: boolean;
  /** D5: how long a click counts, from the click to the start of checkout */
  attributionDays: number;
  /** D4: calendar days a commission stays pending after the payment */
  holdDays: number;
  /** a purchase whose price is below this earns nothing (0 = any) */
  minTransactionCents: number;
  /** available commissions are paid into the SUB balance once they add up to this (0 = at once) */
  payoutMinCents: number;
  /** more referred purchases than this within an hour are held for review */
  burstPerHour: number;
}

export const EXCLUSIVE_AFFILIATE_DEFAULTS: ExclusiveAffiliateConfig = {
  enabled: true,
  rateBp: 1000,
  basis: "price",
  fixedCents: 0,
  subsequentPurchases: false,
  attributionDays: 30,
  holdDays: 14,
  minTransactionCents: 0,
  payoutMinCents: 0,
  burstPerHour: 5,
};

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const int = (v: unknown, d: number, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);

/** Cleans a saved value the same way `xaff_config()` reads it: a malformed field is its default, numbers are clamped. */
export function normalizeExclusiveAffiliateConfig(raw: unknown): ExclusiveAffiliateConfig {
  const d = EXCLUSIVE_AFFILIATE_DEFAULTS;
  const r = isRecord(raw) ? raw : {};
  return {
    enabled: bool(r.enabled, d.enabled),
    rateBp: int(r.rateBp, d.rateBp, 0, 5000),
    basis: isExclusiveAffiliateBasis(r.basis) ? r.basis : d.basis,
    fixedCents: int(r.fixedCents, d.fixedCents, 0, 100_000),
    subsequentPurchases: bool(r.subsequentPurchases, d.subsequentPurchases),
    attributionDays: int(r.attributionDays, d.attributionDays, 1, 365),
    holdDays: int(r.holdDays, d.holdDays, 0, 365),
    minTransactionCents: int(r.minTransactionCents, d.minTransactionCents, 0, 100_000_000),
    payoutMinCents: int(r.payoutMinCents, d.payoutMinCents, 0, 10_000_000),
    burstPerHour: int(r.burstPerHour, d.burstPerHour, 1, 1000),
  };
}

/**
 * What one commission would be, in USD cents — the same arithmetic as `xaff_on_purchase_paid` (integer floor), for
 * the terms shown to members and the admin's preview. The database computes the real one.
 */
export function commissionFor(input: { priceCents: number; buyerFeeCents: number }, terms: { basis: ExclusiveAffiliateBasis; rateBp: number; fixedCents: number }): number {
  if (terms.basis === "fixed") return Math.max(0, Math.floor(terms.fixedCents));
  const base = terms.basis === "platform_fee" ? input.buyerFeeCents : input.priceCents;
  return Math.max(0, Math.floor((Math.max(0, Math.floor(base)) * Math.max(0, Math.floor(terms.rateBp))) / 10_000));
}

/** "10%" / "12.5%" / "$1.50 per subscription" — the rate as members read it. */
export function rateLabel(terms: { basis: ExclusiveAffiliateBasis; rateBp: number; fixedCents: number }): string {
  if (terms.basis === "fixed") return `$${(terms.fixedCents / 100).toFixed(2)} per subscription`;
  const pct = terms.rateBp / 100;
  const s = Number.isInteger(pct) ? String(pct) : pct.toFixed(2).replace(/0+$/, "");
  return terms.basis === "platform_fee" ? `${s}% of the platform fee` : `${s}% of the subscription price`;
}
