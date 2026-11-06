import { beforeEach, describe, expect, it, vi } from "vitest";

/* Owner 2026-11-06: only a member with an APPROVED crypto deposit may withdraw in crypto. */

const requestCoinWithdrawal = vi.fn();
const authorize = vi.fn();
let claims: { data: unknown[] | null; error: unknown } = { data: [], error: null };
const filters: [string, unknown][] = [];

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1", email_confirmed_at: "2026-01-01" } } }) } }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => {
        filters.push([c, v]);
        return q;
      },
      limit: async () => claims,
    };
    return { from: () => q };
  },
}));
vi.mock("@/lib/rate-limit", () => ({ aiJobCreateLimiter: { limit: async () => ({ success: true }) }, pinLimiter: { limit: async () => ({ success: true }) }, clientId: () => "ip" }));
vi.mock("@/lib/landing/settings", () => ({ getLandingSettings: async () => ({ frenzCoin: { enabled: true, withdrawals: { enabled: true }, crypto: { withdrawals: true } } }) }));
vi.mock("@/lib/crypto/withdrawals", () => ({ CRYPTO_PAYOUT_METHOD: "crypto", cryptoPayoutDetails: () => ({ asset: "USDT", networkName: "Tron", address: "T1" }) }));
vi.mock("@/lib/coin/authorization", () => ({ authorizeCoinWithdrawal: (...a: unknown[]) => authorize(...a) }));
vi.mock("@/lib/coin/notify", () => ({ notifyCoin: vi.fn(), notifyCoinAdmins: vi.fn(), coinMemberLabel: vi.fn() }));
vi.mock("@/lib/coin/server", () => ({ requestCoinWithdrawal: (...a: unknown[]) => requestCoinWithdrawal(...a) }));

const { POST } = await import("./route");
const { hasApprovedCryptoDeposit } = await import("@/lib/crypto/deposits");

const withdraw = () => POST(new Request("https://x/api/coin/crypto-withdrawals", { method: "POST", body: JSON.stringify({ grossCents: 1000, rail: "usdt_trc20", address: "T1", idempotencyKey: "k1", pin: "123456" }) }));

beforeEach(() => {
  requestCoinWithdrawal.mockReset().mockResolvedValue({ ok: true, id: "w1", grossCents: 1000, feeCents: 60, netCents: 940, duplicate: true });
  authorize.mockReset().mockResolvedValue({ ok: true, authorization: "a" });
  filters.length = 0;
});

describe("the crypto withdrawal rule", () => {
  it("refuses a member with no approved crypto deposit, before a PIN attempt is spent or coins are held", async () => {
    claims = { data: [], error: null };
    const res = await withdraw();
    expect(res.status).toBe(403);
    expect(((await res.json()) as { reason: string }).reason).toBe("crypto_deposit_required");
    expect(authorize).not.toHaveBeenCalled();
    expect(requestCoinWithdrawal).not.toHaveBeenCalled();
  });

  it("lets a member with an approved crypto deposit through", async () => {
    claims = { data: [{ reference: "r" }], error: null };
    expect((await withdraw()).status).toBe(200);
    expect(requestCoinWithdrawal).toHaveBeenCalledOnce();
  });

  it("asks only about THIS member's APPROVED claims, so a pending or rejected claim never qualifies", async () => {
    claims = { data: [{ reference: "r" }], error: null };
    await hasApprovedCryptoDeposit("u9");
    expect(filters).toEqual([["user_id", "u9"], ["status", "approved"]]);
  });

  it("fails closed when the lookup errors", async () => {
    claims = { data: null, error: { message: "down" } };
    expect(await hasApprovedCryptoDeposit("u1")).toBe(false);
    expect((await withdraw()).status).toBe(403);
  });
});
