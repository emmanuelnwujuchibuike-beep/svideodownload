import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  0321 — AI plans and Pro / Business paid from the Frenz Coin wallet. The SQL (one transaction, never beside a card plan,
  the renewal window, the role, the expiry) is proven in supabase/tests/0321_wallet_plans.pglite.mjs. Here: the SERVER
  prices it (only plain US-dollar prices — never a guessed conversion), refusals keep their meaning, the sweep renews only
  members who switched it on and tells a short wallet ONCE per period, and a wallet plan's access ends exactly at its end.
*/

const rpc = vi.fn();
const push = vi.fn(async () => ({}));
const email = vi.fn(async () => "sent");
let aiCurrency = "USD";
let sitePrice = "$4.99";
let coinOn = true;
let planRows: Record<string, unknown>[] = [];
let autorenew: Record<string, unknown>[] = [];
const updates: Record<string, unknown>[] = [];

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));
vi.mock("@/lib/ai/credits/plan-welcome", () => ({ welcomeAiPlan: async () => {}, welcomeSitePlan: async () => {} }));
vi.mock("@/lib/landing/settings", () => ({
  getLandingSettings: async () => ({
    frenzCoin: { enabled: coinOn },
    frenzAiCurrency: aiCurrency,
    frenzAiPlans: { enabled: true, plans: { ai_pro: { enabled: true, label: "AI Pro", priceCents: 1000, interval: "monthly" }, ai_max: { enabled: true, label: "AI Max", priceCents: 2000, interval: "yearly" } } },
  }),
}));
vi.mock("@/lib/monetization/pricing", () => ({ getPricing: async () => ({ pro: { price: sitePrice }, business: { price: "Free" } }) }));
vi.mock("@/lib/notifications/smart-delivery", () => ({ sendSmartPush: (...a: unknown[]) => push(...(a as [])) }));
vi.mock("@/lib/email/member-email", () => ({ emailMember: (...a: unknown[]) => email(...(a as [])) }));
vi.mock("@/lib/social/notifications", () => ({ categoryForType: () => "premium" }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) => rpc(name, args),
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      const chain = () => q;
      Object.assign(q, {
        select: chain, eq: chain, in: chain, gte: chain, lte: chain,
        limit: async () => ({ data: table === "ai_subscriptions" ? planRows : [], error: null }),
        update: (v: Record<string, unknown>) => {
          updates.push(v);
          const u: Record<string, unknown> = {};
          Object.assign(u, { eq: () => u, select: async () => ({ data: [{ user_id: "x" }], error: null }), then: (r: (x: unknown) => unknown) => r({ error: null }) });
          return u;
        },
        then: (r: (x: unknown) => unknown) => r({ data: table === "coin_autorenewals" ? autorenew : [], error: null }),
      });
      return q;
    },
  }),
}));

const { buyPlanWithCoins, sweepCoinPlanRenewals, walletPlanPrices } = await import("@/lib/plans/wallet-plans");
const { subscriptionIsActive } = await import("@/lib/ai/credits/subscription");
const { flutterwaveSitePlanCurrent } = await import("@/lib/monetization/plan");

const U = "00000000-0000-4000-8000-000000000001";
const END = new Date(Date.now() + 5 * 3_600_000).toISOString();

beforeEach(() => {
  rpc.mockReset();
  push.mockClear();
  email.mockClear();
  updates.length = 0;
  aiCurrency = "USD";
  sitePrice = "$4.99";
  coinOn = true;
  planRows = [{ user_id: U, plan: "ai_pro", current_period_end: END }];
  autorenew = [{ user_id: U, failure_notified_for: null }];
});

describe("prices — the server's, dollars only", () => {
  it("AI plans at their USD price; Pro at its /pricing dollar price; a non-dollar price is not offered", async () => {
    expect(await walletPlanPrices()).toEqual({ enabled: true, ai: { ai_pro: 1000, ai_max: 2000 }, site: { pro: 499, business: null } });
  });
  it("teeth: an AI price list in naira is never sent to the wallet (no guessed rate)", async () => {
    aiCurrency = "NGN";
    expect((await walletPlanPrices()).ai).toEqual({ ai_pro: null, ai_max: null });
    expect(await buyPlanWithCoins({ userId: U, target: "ai_plan", plan: "ai_pro" })).toMatchObject({ ok: false, reason: "not_offered" });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("nothing is offered while Frenz Coin is off", async () => {
    coinOn = false;
    expect(await walletPlanPrices()).toMatchObject({ enabled: false, ai: { ai_pro: null }, site: { pro: null } });
  });
});

describe("buying", () => {
  it("sends the plan's price and interval — a yearly AI plan is a year", async () => {
    rpc.mockResolvedValueOnce({ data: { ok: true, period_end: END, balance: 0, renewal: false }, error: null });
    await buyPlanWithCoins({ userId: U, target: "ai_plan", plan: "ai_max" });
    expect(rpc.mock.calls[0]).toEqual(["buy_plan_with_coins", expect.objectContaining({ p_user: U, p_target: "ai_plan", p_plan: "ai_max", p_cents: 2000, p_interval: "yearly", p_source: "member", p_renew_window_days: 3 })]);
  });
  it("a card plan still renewing is refused with what to do", async () => {
    rpc.mockResolvedValueOnce({ data: { ok: false, reason: "card_subscription_active" }, error: null });
    expect(await buyPlanWithCoins({ userId: U, target: "site_plan", plan: "pro" })).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("Cancel it first") });
  });
  it("an unknown plan never reaches the database", async () => {
    expect(await buyPlanWithCoins({ userId: U, target: "site_plan", plan: "ai_pro" })).toMatchObject({ ok: false, reason: "not_offered" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("the renewal sweep", () => {
  it("renews an opted-in member's current plan as an automatic renewal", async () => {
    rpc.mockResolvedValue({ data: { ok: true, period_end: END, balance: 0, renewal: true }, error: null });
    expect(await sweepCoinPlanRenewals()).toEqual({ checked: 1, renewed: 1, failedNotified: 0 });
    expect(rpc.mock.calls[0]![1]).toMatchObject({ p_plan: "ai_pro", p_source: "auto" });
  });
  it("a short wallet is told once — push and email — and the period is recorded first", async () => {
    rpc.mockResolvedValue({ data: { ok: false, reason: "insufficient", needed: 1000, available: 250 }, error: null });
    expect(await sweepCoinPlanRenewals()).toEqual({ checked: 1, renewed: 0, failedNotified: 1 });
    expect(updates).toContainEqual(expect.objectContaining({ failure_notified_for: END }));
    expect(push).toHaveBeenCalledTimes(1);
    expect(email).toHaveBeenCalledTimes(1);
  });
  it("teeth: already told for this period → nothing sent again; nobody opted in → nothing tried", async () => {
    autorenew = [{ user_id: U, failure_notified_for: END }];
    rpc.mockResolvedValue({ data: { ok: false, reason: "insufficient", needed: 1000, available: 250 }, error: null });
    expect(await sweepCoinPlanRenewals()).toMatchObject({ failedNotified: 0 });
    expect(push).not.toHaveBeenCalled();
    rpc.mockClear();
    autorenew = [];
    expect(await sweepCoinPlanRenewals()).toEqual({ checked: 0, renewed: 0, failedNotified: 0 });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("a wallet plan's access ends exactly at its end", () => {
  const past = new Date(Date.now() - 60_000).toISOString();
  const future = new Date(Date.now() + 60_000).toISOString();
  it("AI plan: on before the end, off right after — no card-renewal grace", () => {
    expect(subscriptionIsActive({ status: "active", current_period_end: future, provider: "wallet", cancel_at_period_end: true })).toBe(true);
    expect(subscriptionIsActive({ status: "active", current_period_end: past, provider: "wallet", cancel_at_period_end: true })).toBe(false);
    // teeth: a Paystack row in the same state keeps its renewal grace
    expect(subscriptionIsActive({ status: "active", current_period_end: past, provider: "paystack" })).toBe(true);
  });
  it("Pro / Business: the same", () => {
    expect(flutterwaveSitePlanCurrent({ provider: "wallet", current_period_end: future, cancel_at_period_end: true })).toBe(true);
    expect(flutterwaveSitePlanCurrent({ provider: "wallet", current_period_end: past, cancel_at_period_end: false })).toBe(false);
  });
});
