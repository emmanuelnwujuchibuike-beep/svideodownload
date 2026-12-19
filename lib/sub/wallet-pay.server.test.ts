import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  Financial Ecosystem 2.0 (0362; owner confirmed 2026-12-19, Q2): Exclusive Sub is NEVER paid or renewed in Frenz Coin.
  The 0320 path is closed: paySubWithCoins refuses before the database, and the renewal sweep turns each member's coin
  auto-renewal off and tells them ONCE to renew on the website. The database refuses it too
  (supabase/tests/0362_apple_iap.pglite.mjs). Exclusive subscriptions already paid run to their end.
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

describe("Exclusive Sub is never paid in coins", () => {
  it("refused before the database, whatever the wallet holds", async () => {
    expect(await paySubWithCoins({ subscriberId: M, creatorId: C })).toMatchObject({ ok: false, status: 409, reason: "exclusive_not_from_coin" });
    expect(await paySubWithCoins({ subscriberId: M, creatorId: C, source: "auto" })).toMatchObject({ ok: false, reason: "exclusive_not_from_coin" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refused while Frenz Coin is off too (never a different answer)", async () => {
    coinEnabled = false;
    expect(await paySubWithCoins({ subscriberId: M, creatorId: C })).toMatchObject({ ok: false, reason: "exclusive_not_from_coin" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("the renewal sweep retires coin renewals", () => {
  it("turns a member's coin auto-renewal off, never charges, and tells them once to renew on the website", async () => {
    expect(await sweepCoinSubRenewals()).toEqual({ checked: 1, renewed: 0, failedNotified: 1 });
    expect(rpc).not.toHaveBeenCalled();
    expect(updates).toContainEqual(expect.objectContaining({ enabled: false, failure_notified_for: END }));
    expect(push).toHaveBeenCalledTimes(1);
    expect(email).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(email.mock.calls[0])).toMatch(/website/);
    expect(JSON.stringify(email.mock.calls[0])).not.toMatch(/Top up your wallet/);
  });

  it("never touches a member who didn't switch it on", async () => {
    autorenew = [];
    expect(await sweepCoinSubRenewals()).toEqual({ checked: 0, renewed: 0, failedNotified: 0 });
    expect(rpc).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});
