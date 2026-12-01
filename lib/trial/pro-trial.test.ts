import { describe, expect, it } from "vitest";

import {
  clampTrialDays,
  dollarsToCents,
  validateTrialFee,
  effectiveTrialEnd,
  durationChangePreview,
  formatTrialMoney,
  intervalFromPeriod,
  PRO_TRIAL_DEFAULT_DAYS,
  PRO_TRIAL_FEE,
  PAYSTACK_MIN_CARD_CHECK,
  PRO_TRIAL_FEE_DEFAULTS,
  PRO_TRIAL_FEE_SHOWN,
  trialFees,
  subscriptionPriceLabel,
  trialConsentText,
  trialEndDate,
  trialFeeAppliedLabel,
  trialFeeDescription,
  trialFeeTerms,
  trialOfferSummary,
  trialTimeLeft,
  type ProTrialOffer,
} from "./pro-trial";

const DAY = 86_400_000;
const START = Date.parse("2026-12-01T14:15:00Z");
const offer: ProTrialOffer = { planName: "Pro", durationDays: 3, fee: PRO_TRIAL_FEE, feeShown: PRO_TRIAL_FEE_SHOWN, subscription: { amountMinor: 750_000, currency: "NGN" }, interval: "monthly" };

describe("the fee and the trial length", () => {
  it("is ₦200 in NGN, fixed, and a 3-day default", () => {
    expect(PRO_TRIAL_FEE).toEqual({ amountMinor: 20_000, currency: "NGN" });
    expect(formatTrialMoney(PRO_TRIAL_FEE)).toBe("₦200");
    expect(Object.isFrozen(PRO_TRIAL_FEE)).toBe(true);
    expect(PRO_TRIAL_DEFAULT_DAYS).toBe(3);
  });
  it("keeps an admin duration whole and inside 1–30", () => {
    expect(clampTrialDays(5)).toBe(5);
    expect(clampTrialDays(0)).toBe(1);
    expect(clampTrialDays(99)).toBe(30);
    expect(clampTrialDays(Number.NaN)).toBe(3);
  });
});

describe("dates", () => {
  it("ends exactly N days after the start, at the same hour", () => {
    expect(trialEndDate(START, 3).toISOString()).toBe("2026-12-04T14:15:00.000Z");
  });
  it("🔴 applies a duration change to a RUNNING trial: 2 days into 3, changed to 5 → ends 5 days after its own start", () => {
    const now = START + 2 * DAY;
    const p = durationChangePreview({ startedAt: START, oldDays: 3, newDays: 5, now });
    expect(p.oldEnd.getTime()).toBe(START + 3 * DAY);
    expect(p.newEnd.getTime()).toBe(START + 5 * DAY);
    expect(p.floored).toBe(false);
  });
  it("🔴 D1: a shorter duration never ends before the consented date, nor within 24 h of the change", () => {
    // 2 days into a 3-day trial, cut to 1 day: max(day 1, consented day 3, change day 2 + 24 h = day 3) = day 3
    const cut = durationChangePreview({ startedAt: START, oldDays: 3, newDays: 1, now: START + 2 * DAY });
    expect(cut.newEnd.getTime()).toBe(START + 3 * DAY);
    expect(cut.floored).toBe(true);
    // a change 2 hours before the end: never sooner than the change + 24 h
    const late = durationChangePreview({ startedAt: START, oldDays: 3, newDays: 1, now: START + 3 * DAY - 2 * 3_600_000 });
    expect(late.newEnd.getTime()).toBe(START + 4 * DAY - 2 * 3_600_000);
  });
  it("effectiveTrialEnd is the same MAX the database uses (0332 pro_trial_effective_end)", () => {
    expect(effectiveTrialEnd({ startedAt: START, durationDays: 5, consentedAt: START + 3 * DAY }).getTime()).toBe(START + 5 * DAY);
    expect(effectiveTrialEnd({ startedAt: START, durationDays: 1, consentedAt: START + 3 * DAY, minEndAt: null }).getTime()).toBe(START + 3 * DAY);
    expect(effectiveTrialEnd({ startedAt: START, durationDays: 1, consentedAt: START + 3 * DAY, minEndAt: START + 4 * DAY }).getTime()).toBe(START + 4 * DAY);
  });
  it("words the time left once, without a timer", () => {
    const end = START + 3 * DAY;
    expect(trialTimeLeft(end, START)).toBe("3 days left");
    expect(trialTimeLeft(end, end - (2 * DAY + 5 * 3_600_000))).toBe("2 days, 5 hours left");
    expect(trialTimeLeft(end, end - 3_600_000)).toBe("1 hour left");
    expect(trialTimeLeft(end, end - 60_000)).toBe("Less than an hour left");
    expect(trialTimeLeft(end, end + 1)).toBe("Ended");
  });
});

describe("money and interval come from the offer, never from this module", () => {
  it("formats each currency as it is charged", () => {
    expect(formatTrialMoney({ amountMinor: 750_000, currency: "NGN" })).toBe("₦7,500");
    expect(formatTrialMoney({ amountMinor: 499, currency: "USD" })).toBe("$4.99");
    expect(formatTrialMoney({ amountMinor: 12_000, currency: "GHS" })).toMatch(/120\.00/);
  });
  it("reads the interval a /pricing period names", () => {
    expect(intervalFromPeriod("/mo")).toBe("monthly");
    expect(intervalFromPeriod("/year")).toBe("annually");
    expect(intervalFromPeriod("")).toBeNull();
    expect(subscriptionPriceLabel(offer)).toBe("₦7,500/month");
  });
});

describe("🔴 the disclosure", () => {
  const all = [trialFeeDescription(), trialFeeAppliedLabel(PRO_TRIAL_FEE, PRO_TRIAL_FEE_SHOWN), trialFeeTerms(), trialOfferSummary(offer), trialConsentText(offer, trialEndDate(START, 3))];
  // what the ₦200 must never be called
  const FORBIDDEN = /refundable deposit|\bdeposit\b|temporary (authori[sz]ation|hold)|wallet balance|subscription credit|credited to(ward)? your (wallet|balance)/i;

  it("names the fee, says it is charged now, not refundable and not credited", () => {
    expect(trialFeeDescription()).toContain("verify your payment card");
    expect(trialFeeTerms()).toContain("charged immediately");
    expect(trialFeeTerms()).toContain("not refundable");
    expect(trialFeeTerms()).toContain("will not be credited toward your Pro subscription");
  });
  it("never calls it a deposit, a hold, a wallet balance or a credit", () => {
    for (const text of all) expect(text).not.toMatch(FORBIDDEN);
  });
  it("teeth: the forbidden words are caught", () => {
    expect("a refundable deposit of ₦200").toMatch(FORBIDDEN);
    expect("a temporary authorization").toMatch(FORBIDDEN);
    expect("added as subscription credit").toMatch(FORBIDDEN);
  });
  it("🔴 D3: the naira actually charged comes first in the label, the dollar equivalent second — and never on the fee card", () => {
    expect(PRO_TRIAL_FEE_SHOWN).toEqual({ amountMinor: 10, currency: "USD" });
    expect(trialFeeAppliedLabel(PRO_TRIAL_FEE, PRO_TRIAL_FEE_SHOWN)).toBe("Card validity and fraud prevention fee applied: ₦200 (about $0.10), charged now");
    expect(trialFeeDescription()).not.toMatch(/₦d|$d/);
  });
  it("never says free without the card check and the price after it", () => {
    const s = trialOfferSummary(offer);
    expect(s).toContain("Verify your card to claim it");
    expect(s).toContain("Then ₦7,500/month after 3 days");
  });
  it("puts the fee, its terms, the price and the first charge date in the consent", () => {
    const c = trialConsentText(offer, trialEndDate(START, 3));
    expect(c).toContain("one-time ₦200 card validity and fraud prevention fee now");
    expect(c).toContain("not refundable");
    expect(c).toContain("₦7,500/month from Dec 4, 2026");
  });
});

describe("🔴 the fee and the rate are the admin's (owner 2026-11-30)", () => {
  it("defaults to $0.10 at ₦2,000 per $1 — the ₦200 the product started with", () => {
    expect(PRO_TRIAL_FEE_DEFAULTS).toEqual({ feeUsdCents: 10, ngnPerUsd: 2_000 });
    expect(trialFees(PRO_TRIAL_FEE_DEFAULTS)).toEqual({ fee: { amountMinor: 20_000, currency: "NGN" }, feeShown: { amountMinor: 10, currency: "USD" } });
  });
  it("charges fee × rate in naira, exactly", () => {
    expect(validateTrialFee({ feeUsdCents: 20, ngnPerUsd: 1_500 })).toEqual({ ok: true, fee: { amountMinor: 30_000, currency: "NGN" }, feeShown: { amountMinor: 20, currency: "USD" } });
    // a rate with decimals is fine when the product is whole kobo: 10 cents × ₦1,537.5 = 15,375 kobo = ₦153.75
    const r = validateTrialFee({ feeUsdCents: 10, ngnPerUsd: 1_537.5 });
    expect(r).toEqual({ ok: true, fee: { amountMinor: 15_375, currency: "NGN" }, feeShown: { amountMinor: 10, currency: "USD" } });
    expect(r.ok && formatTrialMoney(r.fee)).toBe("₦153.75");
  });
  it("🔴 D3: an amount that is not whole kobo is REFUSED, never rounded", () => {
    // 13 cents × ₦1,537.5 = 19,987.5 kobo — the old code rounded this to ₦199.88
    expect(validateTrialFee({ feeUsdCents: 13, ngnPerUsd: 1_537.5 })).toEqual({ ok: false, reason: "not_whole_kobo" });
    expect(trialFees({ feeUsdCents: 13, ngnPerUsd: 1_537.5 }).fee.amountMinor).toBe(19_987.5);
    expect(validateTrialFee({ feeUsdCents: 10, ngnPerUsd: 1_537.12345 })).toEqual({ ok: false, reason: "rate_too_precise" });
    expect(validateTrialFee({ feeUsdCents: 10.5, ngnPerUsd: 2_000 })).toEqual({ ok: false, reason: "fee_not_whole_cents" });
  });
  it("enforces the bounds and Paystack's ₦50 floor", () => {
    expect(PAYSTACK_MIN_CARD_CHECK).toEqual({ amountMinor: 5_000, currency: "NGN" });
    expect(validateTrialFee({ feeUsdCents: 2, ngnPerUsd: 1_500 })).toEqual({ ok: false, reason: "below_paystack_minimum" });
    expect(validateTrialFee({ feeUsdCents: 0, ngnPerUsd: 2_000 })).toEqual({ ok: false, reason: "fee_out_of_range" });
    expect(validateTrialFee({ feeUsdCents: 10_001, ngnPerUsd: 2_000 })).toEqual({ ok: false, reason: "fee_out_of_range" });
    expect(validateTrialFee({ feeUsdCents: 10, ngnPerUsd: 0.5 })).toEqual({ ok: false, reason: "rate_out_of_range" });
    expect(validateTrialFee({ feeUsdCents: 10, ngnPerUsd: Number.NaN })).toEqual({ ok: false, reason: "rate_out_of_range" });
    expect(validateTrialFee({ feeUsdCents: 25, ngnPerUsd: 200 }).ok).toBe(true); // exactly ₦50
  });
  it("reads dollars from TEXT into exact cents (0.1 × 100 is not 10 in floating point)", () => {
    expect(dollarsToCents("0.10")).toBe(10);
    expect(dollarsToCents("0.1")).toBe(10);
    expect(dollarsToCents("2")).toBe(200);
    expect(dollarsToCents("0.105")).toBeNull();
    expect(dollarsToCents("-1")).toBeNull();
    expect(dollarsToCents("")).toBeNull();
  });
});
