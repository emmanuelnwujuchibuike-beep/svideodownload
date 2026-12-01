/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE PRO FREE TRIAL — what the member is SHOWN (Phase 2, UI only, 2026-11-30)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Pure and client-safe: the types every trial screen draws from, the fixed card-check fee, and the date, money and
 * copy rules. No payment, no database, no entitlement here: the trial ENGINE (Phase 4) is what charges the fee,
 * creates the Paystack subscription and decides who is Pro. Until it exists, lib/trial/pro-trial-source.ts answers
 * "no trial" everywhere, so no member is offered a trial that cannot be completed.
 *
 * Every amount a member sees comes from an OFFER: the fee (fixed ₦200) and the subscription the existing Pro plan
 * charges on the member's own payment route, in that route's currency. Nothing here holds a Pro price.
 */

/** An amount as a payment route charges it: integer minor units (kobo, cents) and its ISO currency. */
export interface TrialMoney {
  amountMinor: number;
  currency: string;
}

/** The billing intervals Paystack plans use (the engine passes the configured plan's own). */
export type BillingInterval = "daily" | "weekly" | "monthly" | "quarterly" | "biannually" | "annually";

/**
 * ── THE CARD-VALIDITY AND FRAUD-PREVENTION FEE — set by the admin (owner, 2026-11-30: "rate should be configured by
 * admin, and fee should be configured by admin") ──────────────────────────────────────────────────────────────────────
 * The admin sets the fee in US dollars (what the label under the verify button shows) and the rate (naira per $1).
 * Paystack charges fee × rate in naira, and its checkout shows that naira. Charged immediately, not refundable, not
 * credited toward the subscription. The defaults ($0.10 at ₦2,000 per $1) are the ₦200 the product started with.
 */
export interface ProTrialFeeConfig {
  /** The fee shown to members, in US cents. */
  feeUsdCents: number;
  /** Naira per US$1 — the rate the fee is charged at. */
  ngnPerUsd: number;
}
export const PRO_TRIAL_FEE_DEFAULTS: Readonly<ProTrialFeeConfig> = Object.freeze({ feeUsdCents: 10, ngnPerUsd: 2_000 });
/** The bounds the admin form accepts (a UI bound; the engine enforces its own). */
export const PRO_TRIAL_FEE_BOUNDS = Object.freeze({ minUsdCents: 1, maxUsdCents: 10_000, minRate: 1, maxRate: 100_000 });
/** Paystack's own guidance for a card-tokenizing first charge: at least NGN 50 (recurring-charges docs, Phase 1 audit). */
export const PAYSTACK_MIN_CARD_CHECK: TrialMoney = Object.freeze({ amountMinor: 5_000, currency: "NGN" });

/**
 * What a fee configuration shows and charges: the dollars on the label, and fee × rate in naira (kobo).
 * EXACT — never rounded (owner, D3: "do not silently round an invalid configured amount"). A configuration whose naira is
 * not a whole kobo amount comes out fractional here and is refused by validateTrialFee; nothing may charge it.
 */
export function trialFees(cfg: ProTrialFeeConfig): { fee: TrialMoney; feeShown: TrialMoney } {
  // US cents × naira per dollar = kobo (cents/100 × rate × 100)
  return { fee: { amountMinor: cfg.feeUsdCents * cfg.ngnPerUsd, currency: "NGN" }, feeShown: { amountMinor: cfg.feeUsdCents, currency: "USD" } };
}

export type TrialFeeRefusal = "fee_not_whole_cents" | "fee_out_of_range" | "rate_out_of_range" | "rate_too_precise" | "not_whole_kobo" | "below_paystack_minimum";

/** The most decimal places a rate may carry (₦1,537.2500 per $1 is fine; more precision is refused, not rounded). */
export const PRO_TRIAL_RATE_MAX_DECIMALS = 4;

/**
 * Server-side (and admin-form) validation of a fee configuration: whole US cents inside the bounds, a rate inside the
 * bounds with at most 4 decimals, a naira charge that is an EXACT whole number of kobo, and at least Paystack's ₦50.
 * Refused — never rounded — when any of those fails.
 */
export function validateTrialFee(cfg: ProTrialFeeConfig): { ok: true; fee: TrialMoney; feeShown: TrialMoney } | { ok: false; reason: TrialFeeRefusal } {
  const { feeUsdCents: cents, ngnPerUsd: rate } = cfg;
  if (!Number.isInteger(cents)) return { ok: false, reason: "fee_not_whole_cents" };
  if (cents < PRO_TRIAL_FEE_BOUNDS.minUsdCents || cents > PRO_TRIAL_FEE_BOUNDS.maxUsdCents) return { ok: false, reason: "fee_out_of_range" };
  if (!Number.isFinite(rate) || rate < PRO_TRIAL_FEE_BOUNDS.minRate || rate > PRO_TRIAL_FEE_BOUNDS.maxRate) return { ok: false, reason: "rate_out_of_range" };
  const scale = 10 ** PRO_TRIAL_RATE_MAX_DECIMALS;
  const rateScaled = Math.round(rate * scale);
  if (Math.abs(rateScaled - rate * scale) > 1e-6) return { ok: false, reason: "rate_too_precise" };
  // integer maths: kobo × scale = cents × rate × scale — whole kobo only when that divides exactly
  const koboScaled = cents * rateScaled;
  if (koboScaled % scale !== 0) return { ok: false, reason: "not_whole_kobo" };
  const kobo = koboScaled / scale;
  if (kobo < PAYSTACK_MIN_CARD_CHECK.amountMinor) return { ok: false, reason: "below_paystack_minimum" };
  return { ok: true, fee: { amountMinor: kobo, currency: "NGN" }, feeShown: { amountMinor: cents, currency: "USD" } };
}

/**
 * "0.10" → 10, "2" → 200, "0.105" → null. Parsed from the TEXT, never via floating point (0.1 × 100 is not exactly 10
 * in binary floating point). null = not a whole number of US cents — refused, never rounded.
 */
export function dollarsToCents(text: string): number | null {
  const m = /^\s*(\d{1,6})(?:\.(\d{1,2}))?\s*$/.exec(text);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
}

/** The admin's words for each refusal. */
export function trialFeeRefusalText(r: TrialFeeRefusal): string {
  switch (r) {
    case "fee_not_whole_cents":
      return "The fee must be a whole number of US cents.";
    case "fee_out_of_range":
      return `The fee must be from $${(PRO_TRIAL_FEE_BOUNDS.minUsdCents / 100).toFixed(2)} to $${(PRO_TRIAL_FEE_BOUNDS.maxUsdCents / 100).toFixed(2)}.`;
    case "rate_out_of_range":
      return `The rate must be from ₦${PRO_TRIAL_FEE_BOUNDS.minRate} to ₦${PRO_TRIAL_FEE_BOUNDS.maxRate.toLocaleString("en-US")} per US dollar.`;
    case "rate_too_precise":
      return `The rate may have at most ${PRO_TRIAL_RATE_MAX_DECIMALS} decimal places.`;
    case "not_whole_kobo":
      return "Fee × rate must be an exact naira amount in whole kobo. Change the fee or the rate — it is never rounded.";
    case "below_paystack_minimum":
      return `Fee × rate is below ${formatTrialMoney(PAYSTACK_MIN_CARD_CHECK)}, the smallest card check Paystack supports.`;
  }
}

/** The fee at the default configuration: ₦200 charged. */
export const PRO_TRIAL_FEE: TrialMoney = Object.freeze(trialFees(PRO_TRIAL_FEE_DEFAULTS).fee);

/**
 * How the fee is SHOWN on Frenzsave at the default configuration (owner, 2026-11-30: "a small label below the verify
 * button that says card validity and fraud prevention fee applied ($0.1), then the checkout shows the price in naira").
 * Only that label names an amount; the card itself and the button carry none.
 */
export const PRO_TRIAL_FEE_SHOWN: TrialMoney = Object.freeze(trialFees(PRO_TRIAL_FEE_DEFAULTS).feeShown);

/** The trial length a new configuration starts with. The admin changes it (Admin → Pricing → Pro free trial). */
export const PRO_TRIAL_DEFAULT_DAYS = 3;
/** The bounds the admin form accepts. A UI bound only, so the engine can enforce its own. */
export const PRO_TRIAL_MIN_DAYS = 1;
export const PRO_TRIAL_MAX_DAYS = 30;

/**
 * What one member may start: produced by the engine for THIS member's payment route, or not at all.
 * Absent = no trial on that route (the existing checkout shows exactly as before).
 */
export interface ProTrialOffer {
  /** The configured plan's name, e.g. "Pro". */
  planName: string;
  /** The configured trial length, in days. */
  durationDays: number;
  /** What Paystack charges for the card check — PRO_TRIAL_FEE in this version (shown in naira on Paystack's checkout). */
  fee: TrialMoney;
  /** The fee as Frenzsave's label shows it — PRO_TRIAL_FEE_SHOWN in this version. */
  feeShown: TrialMoney;
  /** What the existing Pro plan charges when the trial ends, in the route's own currency. */
  subscription: TrialMoney;
  /** The existing Pro plan's interval. */
  interval: BillingInterval;
}

export type ProTrialState = "active" | "cancelled" | "expired" | "converted" | "payment_failed";

/** One member's trial as the account page shows it. Entitlement is NOT read from here — the backend decides. */
export interface ProTrialStatus {
  state: ProTrialState;
  planName: string;
  /** ISO timestamps. `endsAt` is always startedAt + the CURRENT configured duration (admin changes move it). */
  startedAt: string;
  endsAt: string;
  subscription: TrialMoney;
  interval: BillingInterval;
  /** The next subscription charge: the trial end while active, the next renewal once converted, null when none is due. */
  nextChargeAt: string | null;
}

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** A whole number of days inside the admin's bounds (anything unreadable is the default). */
export function clampTrialDays(n: number): number {
  if (!Number.isFinite(n)) return PRO_TRIAL_DEFAULT_DAYS;
  return Math.min(PRO_TRIAL_MAX_DAYS, Math.max(PRO_TRIAL_MIN_DAYS, Math.round(n)));
}

/** The trial's end: its start plus the configured duration (in exact days, so the charge comes at the hour it began). */
export function trialEndDate(startedAt: Date | number | string, durationDays: number): Date {
  const start = new Date(startedAt).getTime();
  return new Date(start + durationDays * DAY_MS);
}

/**
 * 🔴 THE DURATION RULE (owner D1, approved 2026-11-30) — the same formula as public.pro_trial_effective_end (0332):
 *   end = MAX(original start + CURRENT duration, the consented first-charge date, the last change time + 24 hours)
 * A longer duration applies at once. A shorter one never moves a member before the date they agreed to, nor to within
 * 24 hours of the change — so a duration change can never cause an immediate charge.
 */
export function effectiveTrialEnd(input: { startedAt: Date | number | string; durationDays: number; consentedAt: Date | number | string; minEndAt?: Date | number | string | null }): Date {
  const parts = [trialEndDate(input.startedAt, input.durationDays).getTime(), new Date(input.consentedAt).getTime()];
  if (input.minEndAt != null) parts.push(new Date(input.minEndAt).getTime());
  return new Date(Math.max(...parts.filter(Number.isFinite)));
}

/** What a duration change does to a member who started at `startedAt` and agreed to `oldDays` (the admin's preview). */
export function durationChangePreview(input: { startedAt: Date | number; oldDays: number; newDays: number; now: Date | number }): { oldEnd: Date; newEnd: Date; floored: boolean } {
  const oldEnd = trialEndDate(input.startedAt, input.oldDays);
  const plain = trialEndDate(input.startedAt, input.newDays);
  const newEnd = effectiveTrialEnd({ startedAt: input.startedAt, durationDays: input.newDays, consentedAt: oldEnd, minEndAt: new Date(input.now).getTime() + DAY_MS });
  return { oldEnd, newEnd, floored: newEnd.getTime() > plain.getTime() };
}

/** "2 days, 5 hours left" / "5 hours left" / "Less than an hour left" / "Ended" — worked out once per render, never on a timer. */
export function trialTimeLeft(endsAt: Date | number | string, now: Date | number = Date.now()): string {
  const left = new Date(endsAt).getTime() - new Date(now).getTime();
  if (!Number.isFinite(left) || left <= 0) return "Ended";
  if (left < HOUR_MS) return "Less than an hour left";
  const days = Math.floor(left / DAY_MS);
  const hours = Math.floor((left % DAY_MS) / HOUR_MS);
  const d = days === 1 ? "1 day" : `${days} days`;
  const h = hours === 1 ? "1 hour" : `${hours} hours`;
  if (days === 0) return `${h} left`;
  return hours === 0 ? `${d} left` : `${d}, ${h} left`;
}

/** "₦200" · "₦7,500" · "$4.99" · other currencies in their own symbol — the amount exactly as it will be charged. */
export function formatTrialMoney(m: TrialMoney): string {
  const major = m.amountMinor / 100;
  const currency = m.currency.toUpperCase();
  if (currency === "NGN") return `₦${major.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(major) ? 0 : 2, maximumFractionDigits: 2 })}`;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(major);
  } catch {
    return `${currency} ${major.toFixed(2)}`;
  }
}

const INTERVAL: Record<BillingInterval, { noun: string; adverb: string }> = {
  daily: { noun: "day", adverb: "Daily" },
  weekly: { noun: "week", adverb: "Weekly" },
  monthly: { noun: "month", adverb: "Monthly" },
  quarterly: { noun: "quarter", adverb: "Every 3 months" },
  biannually: { noun: "6 months", adverb: "Every 6 months" },
  annually: { noun: "year", adverb: "Yearly" },
};

/** "month" — for "₦7,500/month". */
export function intervalNoun(i: BillingInterval): string {
  return INTERVAL[i].noun;
}
/** "Monthly" — the billing-interval line. */
export function intervalLabel(i: BillingInterval): string {
  return INTERVAL[i].adverb;
}

/** The interval a /pricing period string names ("/mo", "/month", "/yr") — null when it names none. */
export function intervalFromPeriod(period: string | null | undefined): BillingInterval | null {
  const p = String(period ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (["mo", "month", "monthly", "pm"].includes(p)) return "monthly";
  if (["yr", "year", "yearly", "annually", "annual"].includes(p)) return "annually";
  if (["wk", "week", "weekly"].includes(p)) return "weekly";
  if (["quarter", "quarterly", "qtr"].includes(p)) return "quarterly";
  return null;
}

/*
  One formatter per (kind, zone), made once and reused: building an Intl.DateTimeFormat is the expensive part — measured
  2026-11-30 (Node, this machine): 0.176 ms a fresh one vs 0.005 ms reused, ~35x; a Plan page formats ~14 dates.
*/
const FORMATS = { date: { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }, day: { month: "short", day: "numeric", year: "numeric" } } as const;
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(kind: keyof typeof FORMATS, timeZone?: string): Intl.DateTimeFormat {
  const key = `${kind}|${timeZone ?? ""}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { ...FORMATS[kind], ...(timeZone ? { timeZone } : {}) });
    formatters.set(key, f);
  }
  return f;
}

/** "Thu, Dec 3, 2026, 2:15 PM" in the viewer's own time zone (a server render passes its zone explicitly). */
export function formatTrialDate(at: Date | number | string, timeZone?: string): string {
  return formatter("date", timeZone).format(new Date(at));
}
/** "Dec 3, 2026" — a date without the time, for compact lines. */
export function formatTrialDay(at: Date | number | string, timeZone?: string): string {
  return formatter("day", timeZone).format(new Date(at));
}

/* ─────────────────────────────── The words ─────────────────────────────── */

export const TRIAL_FEE_TITLE = "Card Validity & Fraud Prevention Fee";

/** The fee disclosure, in the owner's words — no amount on the card (2026-11-30). Never "deposit", "temporary", "wallet" or "subscription credit". */
export function trialFeeDescription(): string {
  return "A one-time charge is required to verify your payment card and help prevent fraudulent trial registrations.";
}

/** The small label under the verify button — the one place on Frenzsave the fee's amount appears. */
export function trialFeeAppliedLabel(fee: TrialMoney, shown: TrialMoney): string {
  // D3 (owner-approved 2026-11-30): the naira actually charged comes first, the dollar equivalent second
  return `Card validity and fraud prevention fee applied: ${formatTrialMoney(fee)} (about ${formatTrialMoney(shown)}), charged now`;
}
export function trialFeeTerms(): string {
  return "This fee is charged immediately. It is not refundable and will not be credited toward your Pro subscription.";
}

/** "3-day free trial" */
export function trialLengthLabel(days: number): string {
  return `${days}-day free trial`;
}

/** "₦7,500/month" */
export function subscriptionPriceLabel(offer: Pick<ProTrialOffer, "subscription" | "interval">): string {
  return `${formatTrialMoney(offer.subscription)}/${intervalNoun(offer.interval)}`;
}

/** The one-line summary on the Pro card: verify a card to claim it, and the price after — never "free" on its own. */
export function trialOfferSummary(offer: ProTrialOffer): string {
  return `Verify your card to claim it. Then ${subscriptionPriceLabel(offer)} after ${offer.durationDays} ${offer.durationDays === 1 ? "day" : "days"}. Cancel anytime before.`;
}

/** The consent the member ticks before the card step (the fee's amount is on the label under the button). */
export function trialConsentText(offer: ProTrialOffer, firstChargeAt: Date): string {
  return `I agree to a one-time ${formatTrialMoney(offer.fee)} card validity and fraud prevention fee now, which is not refundable, and ${subscriptionPriceLabel(offer)} from ${formatTrialDay(firstChargeAt)} until I cancel.`;
}
