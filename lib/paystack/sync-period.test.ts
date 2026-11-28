import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  Owner, 2026-11-28: "it seems pro users go out of pro in just few days". Paystack disables a subscription it cannot
  charge again (every transfer / USSD payment) days after the member PAID for the month; the sync used to drop them to
  Free on the spot. The real syncPaystackEvent against an in-memory subscriptions row.
*/
type Row = Record<string, unknown>;
let row: Row | null = null;

vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("@/lib/ai/credits/plan-welcome", () => ({ welcomeSitePlan: async () => {} }));
vi.mock("@/lib/analytics/events", () => ({ trackEvent: () => {} }));
vi.mock("@/lib/platform/event-bus", () => ({ emit: () => {} }));
vi.mock("./paystack", () => ({ planForPlanCode: async (c?: string | null) => (c === "PLN_pro" ? "pro" : "free") }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === "subscriptions" ? row : null }) }), ilike: () => ({ maybeSingle: async () => ({ data: null }) }) }),
      upsert: async (patch: Row) => {
        row = { ...(row ?? {}), ...patch };
        return { error: null };
      },
      update: () => ({ eq: () => ({ neq: async () => ({ error: null }) }) }),
    }),
  }),
}));

const DAY = 86_400_000;
beforeEach(() => {
  row = null;
});

describe("a Paystack Pro keeps the month it paid for", () => {
  it("a transfer payment gets a one-month paid period; Paystack disabling the subscription days later does NOT end it", async () => {
    const { syncPaystackEvent } = await import("./sync");
    const { flutterwaveSitePlanCurrent } = await import("@/lib/monetization/plan");
    const paidAt = new Date(Date.now() - 3 * DAY).toISOString();
    await syncPaystackEvent("charge.success", { metadata: { user_id: "u1" }, plan: { plan_code: "PLN_pro" }, paid_at: paidAt, reference: "r1" });
    expect(row!.plan).toBe("pro");
    const end = Date.parse(String(row!.current_period_end));
    expect(end - Date.parse(paidAt)).toBeGreaterThan(27 * DAY);

    // three days later Paystack disables the non-reusable subscription
    await syncPaystackEvent("subscription.disable", { metadata: { user_id: "u1" }, plan: { plan_code: "PLN_pro" } });
    expect(row!.plan).toBe("pro");
    expect(row!.status).toBe("active");
    expect(row!.cancel_at_period_end).toBe(true);
    // still Pro now, and it lapses after the paid month
    const r = row as { provider: string; current_period_end: string; cancel_at_period_end: boolean };
    expect(flutterwaveSitePlanCurrent(r)).toBe(true);
    expect(flutterwaveSitePlanCurrent(r, end + DAY)).toBe(false);
  });

  it("teeth: a disable with nothing paid through still ends the plan", async () => {
    const { syncPaystackEvent } = await import("./sync");
    row = { user_id: "u2", plan: "pro", status: "active", provider: "paystack", current_period_end: new Date(Date.now() - DAY).toISOString() };
    await syncPaystackEvent("subscription.disable", { metadata: { user_id: "u2" } });
    expect(row!.plan).toBe("free");
    expect(row!.status).toBe("canceled");
  });

  it("a renewing Paystack card subscription is never dropped by a stale date — its card renews it", async () => {
    const { flutterwaveSitePlanCurrent } = await import("@/lib/monetization/plan");
    expect(flutterwaveSitePlanCurrent({ provider: "paystack", current_period_end: new Date(Date.now() - 40 * DAY).toISOString(), cancel_at_period_end: false })).toBe(true);
  });

  it("a manual admin grant is one month (owner: 'manual admin should have a monthly')", async () => {
    const { flutterwaveSitePlanCurrent } = await import("@/lib/monetization/plan");
    const inMonth = new Date(Date.now() + 20 * DAY).toISOString();
    expect(flutterwaveSitePlanCurrent({ provider: "manual", current_period_end: inMonth, cancel_at_period_end: true })).toBe(true);
    expect(flutterwaveSitePlanCurrent({ provider: "manual", current_period_end: inMonth, cancel_at_period_end: true }, Date.now() + 21 * DAY)).toBe(false);
    const { readFileSync } = await import("node:fs");
    const route = readFileSync("app/api/admin/plan/route.ts", "utf8");
    expect(route).toContain("monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1);");
    // a member with a Paystack card subscription stays on it, so the card renews the grant
    expect(route).toContain('const renewsByCard = active && held?.provider === "paystack" && !!held.subscription_ref;');
    expect(route).toContain('provider: renewsByCard ? "paystack" : "manual",');
  });
});
