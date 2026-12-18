import { beforeEach, describe, expect, it, vi } from "vitest";

/* GET /api/coin/bank-transfer (0357): signed in only, the member's OWN wallet number and transfers, and "available"
   only when the number, the rate, the wallet number and the deposit switches are all there. */

const s = vi.hoisted(() => ({ user: { id: "u1" } as { id: string } | null, account: { accountNumber: "9902847361", accountName: "Frenz", bankName: "Nombank MFB" } as unknown, rate: 150_000 as number | null, coinOn: true, filteredBy: [] as string[] }));

vi.mock("@/lib/supabase/request-client", () => ({ getRequestSupabase: async () => ({ supabase: {}, user: s.user }) }));
vi.mock("@/lib/bachs/virtual-account-server", () => ({ frenzVirtualAccount: async () => s.account, bankTransferRate: async () => s.rate }));
vi.mock("@/lib/landing/settings", () => ({ getLandingSettings: async () => ({ frenzCoin: { enabled: s.coinOn, deposits: { enabled: true, holdHours: 1, minCents: 100, maxCents: 500_000 } } }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (_fn: string, args: { p_user: string }) => ({ data: args.p_user === "u1" ? "1234567890" : null, error: null }),
    from: () => {
      const q = {
        select: () => q,
        eq: (col: string, val: string) => (s.filteredBy.push(`${col}=${val}`), q),
        order: () => q,
        limit: async () => ({ data: [{ charge_id: "ch_1", amount_minor: 150000, currency: "NGN", amount_cents: 99, status: "credited", received_at: "2026-12-18T10:00:00Z" }], error: null }),
      };
      return q;
    },
  }),
}));

const { GET } = await import("./route");
const call = () => GET(new Request("http://t/api/coin/bank-transfer", { headers: { authorization: "Bearer jwt" } }));

beforeEach(() => {
  s.user = { id: "u1" };
  s.account = { accountNumber: "9902847361", accountName: "Frenz", bankName: "Nombank MFB" };
  s.rate = 150_000;
  s.coinOn = true;
  s.filteredBy = [];
});

describe("GET /api/coin/bank-transfer", () => {
  it("401 signed out", async () => {
    s.user = null;
    expect((await call()).status).toBe(401);
  });

  it("answers the number, the member's own wallet number and their own transfers", async () => {
    const body = await (await call()).json();
    expect(body).toMatchObject({ available: true, walletNumber: "1234567890", koboPerUsd: 150_000, account: { accountNumber: "9902847361" } });
    expect(body.recent[0]).toEqual({ id: "ch_1", paidMinor: 150000, currency: "NGN", amountCents: 99, status: "credited", receivedAt: "2026-12-18T10:00:00Z" });
    expect(s.filteredBy).toContain("user_id=u1");
  });

  it("is not available without the number, a rate, or with deposits off", async () => {
    s.account = null;
    expect((await (await call()).json()).available).toBe(false);
    s.account = { accountNumber: "9902847361", accountName: "Frenz", bankName: "Nombank MFB" };
    s.rate = null;
    expect((await (await call()).json()).available).toBe(false);
    s.rate = 150_000;
    s.coinOn = false;
    expect((await (await call()).json()).available).toBe(false);
  });
});
