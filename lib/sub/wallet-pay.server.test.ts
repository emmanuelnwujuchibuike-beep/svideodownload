import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  0320 — Exclusive subscriptions paid from the Frenz Coin wallet, and renewed from it. The SQL (one transaction, available
  coins only, the renewal window, rollback) is proven in supabase/tests/0320_wallet_subscriptions.pglite.mjs. Here: the
  SERVER's price reaches the database, refusals keep their meaning, and the renewal sweep renews only members who switched
  it on, tells a member whose wallet is short ONCE per period, and stays quiet after that.
*/

const rpc = vi.fn();
const push = vi.fn(async () => ({}));
const email = vi.fn(async () => "sent");
let memberships: Record<string, unknown>[] = [];
let autorenew: Record<string, unknown>[] = [];
const updates: Record<string, unknown>[] = [];
let coinEnabled = true;

vi.mock("server-only", () => ({}));
vi.mock("@/lib/landing/settings", () => ({ getLandingSettings: async () => ({ frenzCoin: { enabled: coinEnabled } }) }));
vi.mock("@/lib/notifications/smart-delivery", () => ({ sendSmartPush: (...a: unknown[]) => push(...(a as [])) }));
vi.mock("@/lib/email/member-email", () => ({ emailMember: (...a: unknown[]) => email(...(a as [])) }));
vi.mock("@/lib/social/notifications", () => ({ categoryForType: () => "premium" }));
vi.mock("./server", () => ({
  subPurchasePlan: async () => ({ ok: true, cfg: { holdDays: 0 }, choice: { months: 1, periodDays: 30, promotionId: null }, charge: { priceCents: 1000, feeCents: 100, totalCents: 1100, feeBp: 1000 } }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) => rpc(name, args),
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      const chain = () => q;
      Object.assign(q, {
        select: chain, eq: chain, in: chain, gte: chain, lte: chain, is: chain,
        limit: async () => ({ data: table === "creator_memberships" ? memberships : [], error: null }),
        maybeSingle: async () => ({ data: { handle: "maker", display_name: "Maker" }, error: null }),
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

const { paySubWithCoins, sweepCoinSubRenewals } = await import("@/lib/sub/wallet-pay");

const M = "00000000-0000-4000-8000-000000000001";
const C = "00000000-0000-4000-8000-000000000010";
const END = new Date(Date.now() + 6 * 3_600_000).toISOString();

beforeEach(() => {
  rpc.mockReset();
  push.mockClear();
  email.mockClear();
  updates.length = 0;
  coinEnabled = true;
  memberships = [{ creator_id: C, member_id: M, period_end: END, status: "active", billing: "sub" }];
  autorenew = [{ user_id: M, target: C, failure_notified_for: null }];
});

describe("paying an Exclusive subscription with coins", () => {
  it("sends the SERVER's price + fee, the period, the hold and the renewal window — and a wallet reference", async () => {
    rpc.mockResolvedValueOnce({ data: { ok: true, period_end: END, balance: 3900 }, error: null });
    expect(await paySubWithCoins({ subscriberId: M, creatorId: C })).toMatchObject({ ok: true, balanceCents: 3900, totalCents: 1100 });
    const [name, args] = rpc.mock.calls[0]!;
    expect(name).toBe("pay_sub_with_coins");
    expect(args).toMatchObject({ p_subscriber: M, p_creator: C, p_price_cents: 1000, p_fee_cents: 100, p_total_cents: 1100, p_period_days: 30, p_hold_days: 0, p_months: 1, p_source: "member", p_renew_window_days: 3 });
    expect(String(args.p_reference)).toMatch(/^frenz_sub_fc_[0-9a-f-]{36}$/);
  });

  it("not enough coins comes back with what's needed and what's available; nothing else is asked", async () => {
    rpc.mockResolvedValueOnce({ data: { ok: false, reason: "insufficient", needed: 1100, available: 300 }, error: null });
    expect(await paySubWithCoins({ subscriberId: M, creatorId: C })).toMatchObject({ ok: false, status: 402, reason: "insufficient", neededCents: 1100, availableCents: 300 });
  });

  it("refused before the database while Frenz Coin is off", async () => {
    coinEnabled = false;
    expect(await paySubWithCoins({ subscriberId: M, creatorId: C })).toMatchObject({ ok: false, reason: "wallet_off" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("the renewal sweep", () => {
  it("renews a member who switched it on, as an automatic renewal, and tells them", async () => {
    rpc.mockResolvedValueOnce({ data: { ok: true, period_end: END, balance: 100 }, error: null });
    expect(await sweepCoinSubRenewals()).toEqual({ checked: 1, renewed: 1, failedNotified: 0 });
    expect(rpc.mock.calls[0]![1]).toMatchObject({ p_source: "auto", p_months: 1 });
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("never touches a member who didn't switch it on", async () => {
    autorenew = [];
    expect(await sweepCoinSubRenewals()).toEqual({ checked: 0, renewed: 0, failedNotified: 0 });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("a short wallet: one push and one email for this period, the period recorded first", async () => {
    rpc.mockResolvedValue({ data: { ok: false, reason: "insufficient", needed: 1100, available: 300 }, error: null });
    expect(await sweepCoinSubRenewals()).toEqual({ checked: 1, renewed: 0, failedNotified: 1 });
    expect(updates).toContainEqual(expect.objectContaining({ failure_notified_for: END }));
    expect(push).toHaveBeenCalledTimes(1);
    expect(email).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(email.mock.calls[0])).toContain("$3.00");
  });

  it("teeth: already told for this period → it still tries, but sends nothing", async () => {
    autorenew = [{ user_id: M, target: C, failure_notified_for: END }];
    rpc.mockResolvedValue({ data: { ok: false, reason: "insufficient", needed: 1100, available: 300 }, error: null });
    expect(await sweepCoinSubRenewals()).toEqual({ checked: 1, renewed: 0, failedNotified: 0 });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
    expect(email).not.toHaveBeenCalled();
  });
});
