import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("./promo", () => ({ isPromoActiveNow: async () => false }));

const { flutterwaveSitePlanCurrent, KNOWN_PLAN_PROVIDERS, subscriptionRowCurrent, TRIAL_CONVERSION_GRACE_MS } = await import("./plan");

/*
  Phase 4B regression matrix (owner-approved 2026-11-30): every provider and status the entitlement resolver knows,
  so adding the Pro free trial (paystack_trial) and closing the unknown-provider hole changed NOTHING for existing
  members. Times are relative to NOW.
*/
const NOW = Date.parse("2026-12-01T12:00:00Z");
const H = 3_600_000;
const D = 24 * H;
const at = (ms: number) => new Date(NOW + ms).toISOString();
const live = (row: Parameters<typeof subscriptionRowCurrent>[0]) => subscriptionRowCurrent(row, NOW);

describe("existing providers behave exactly as before", () => {
  it("paystack: a renewing card plan is lifecycle-driven (current even with a stale or missing date)", () => {
    expect(live({ provider: "paystack", status: "active", current_period_end: at(-30 * D), cancel_at_period_end: false })).toBe(true);
    expect(live({ provider: "paystack", status: "active", current_period_end: null, cancel_at_period_end: false })).toBe(true);
  });
  it("paystack: a plan set to end counts exactly to its paid-through date", () => {
    expect(live({ provider: "paystack", status: "active", current_period_end: at(D), cancel_at_period_end: true })).toBe(true);
    expect(live({ provider: "paystack", status: "active", current_period_end: at(-1), cancel_at_period_end: true })).toBe(false);
  });
  it("manual: dated grants end at their date, undated older grants keep going", () => {
    expect(live({ provider: "manual", status: "active", current_period_end: at(D) })).toBe(true);
    expect(live({ provider: "manual", status: "active", current_period_end: at(-1) })).toBe(false);
    expect(live({ provider: "manual", status: "active", current_period_end: null })).toBe(true);
  });
  it("wallet: exactly one paid period", () => {
    expect(live({ provider: "wallet", status: "active", current_period_end: at(1) })).toBe(true);
    expect(live({ provider: "wallet", status: "active", current_period_end: at(-1) })).toBe(false);
    expect(live({ provider: "wallet", status: "active", current_period_end: null })).toBe(false);
  });
  it("flutterwave: paid period + 3-day renewal grace, none once cancelled", () => {
    expect(live({ provider: "flutterwave", status: "active", current_period_end: at(-2 * D), cancel_at_period_end: false })).toBe(true);
    expect(live({ provider: "flutterwave", status: "active", current_period_end: at(-4 * D), cancel_at_period_end: false })).toBe(false);
    expect(live({ provider: "flutterwave", status: "active", current_period_end: at(-1), cancel_at_period_end: true })).toBe(false);
  });
  it("status gates every provider: past_due, canceled, incomplete, unpaid never entitle", () => {
    for (const provider of ["paystack", "manual", "wallet", "flutterwave", "paystack_trial"]) {
      for (const status of ["past_due", "canceled", "incomplete", "unpaid", null]) {
        expect(live({ provider, status, current_period_end: at(10 * D), cancel_at_period_end: false }), `${provider}/${status}`).toBe(false);
      }
    }
  });
});

describe("🔴 the Pro free trial is date-bound (paystack_trial)", () => {
  it("entitles to its end", () => {
    expect(live({ provider: "paystack_trial", status: "trialing", current_period_end: at(D), cancel_at_period_end: false })).toBe(true);
  });
  it("🔴 NO grace after the end — not even a minute (owner, 2026-12-10)", () => {
    expect(TRIAL_CONVERSION_GRACE_MS).toBe(0);
    expect(live({ provider: "paystack_trial", status: "trialing", current_period_end: at(-60_000), cancel_at_period_end: false })).toBe(false);
    expect(live({ provider: "paystack_trial", status: "trialing", current_period_end: at(-5 * H), cancel_at_period_end: false })).toBe(false);
  });
  it("a cancelled trial keeps Pro until its end — and not a second longer", () => {
    expect(live({ provider: "paystack_trial", status: "trialing", current_period_end: at(H), cancel_at_period_end: true })).toBe(true);
    expect(live({ provider: "paystack_trial", status: "trialing", current_period_end: at(-1), cancel_at_period_end: true })).toBe(false);
  });
  it("an expired trial with a missed webhook / stopped sweep is NOT entitled forever", () => {
    expect(live({ provider: "paystack_trial", status: "trialing", current_period_end: at(-30 * D), cancel_at_period_end: false })).toBe(false);
    expect(live({ provider: "paystack_trial", status: "trialing", current_period_end: null, cancel_at_period_end: false })).toBe(false);
  });
});

describe("🔴 an unknown provider never grants Pro (Phase 1 audit: it used to grant it forever)", () => {
  it("is not current, whatever its dates", () => {
    for (const provider of ["stripe", "some_future_rail", "", null, undefined]) {
      expect(flutterwaveSitePlanCurrent({ provider, current_period_end: at(10 * D), cancel_at_period_end: false }, NOW), String(provider)).toBe(false);
      expect(live({ provider, status: "active", current_period_end: null }), String(provider)).toBe(false);
    }
  });
  it("teeth: every provider the resolver knows is listed, and each one CAN be current", () => {
    expect([...KNOWN_PLAN_PROVIDERS].sort()).toEqual(["bachs", "flutterwave", "korapay", "manual", "paystack", "paystack_trial", "wallet"]);
    for (const provider of KNOWN_PLAN_PROVIDERS) {
      expect(live({ provider, status: provider === "paystack_trial" ? "trialing" : "active", current_period_end: at(D), cancel_at_period_end: false }), provider).toBe(true);
    }
  });
});
