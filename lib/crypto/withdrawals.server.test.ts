import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  2026-11-03 — crypto withdrawals: only a network the admin switched on and an address valid on it become payout details;
  "mark sent" accepts only a crypto coin withdrawal, a hash valid on ITS chain, a transaction not already recorded on
  another withdrawal, and completes through the existing resolve_withdrawal (approved first).
*/

let row: Record<string, unknown> | null = null;
let usedBy: { id: string }[] = [];
const resolve = vi.fn(async (_i: { status: string; payoutReference?: string | null }) => ({ ok: true }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/rewards/withdrawals", () => ({ resolveWithdrawal: (i: { status: string; payoutReference?: string | null }) => resolve(i) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      let forUse = false;
      const q = {
        select: () => q,
        eq: (col: string) => {
          if (col === "payout_reference") forUse = true;
          return q;
        },
        neq: () => q,
        limit: async () => ({ data: forUse ? usedBy : [], error: null }),
        maybeSingle: async () => ({ data: row, error: null }),
      };
      return q;
    },
  }),
}));

const { normalizeCoinConfig } = await import("@/lib/coin/config");
const { cryptoPayoutDetails, cryptoWithdrawalOptions, markCryptoWithdrawalSent } = await import("@/lib/crypto/withdrawals");

const TRON = "TQrZ8tKfjW7RkJvFzv5j8yW2v3o7k1nXhq";
const EVM = "0x2f1b6e5b2d3c4a5e6f708192a3b4c5d6e7f80912";
const ID = "00000000-0000-4000-8000-0000000000aa";
const HEX = "cd".repeat(32);
const c = normalizeCoinConfig({ enabled: true, withdrawals: { enabled: true }, crypto: { withdrawals: true, rails: { usdt_trc20: { withdrawals: true }, usdc_polygon: { withdrawals: false } } } });

beforeEach(() => {
  resolve.mockClear();
  usedBy = [];
  row = { id: ID, source: "coin", status: "pending", payout_method: "crypto", payout_details: { rail: "usdt_trc20" } };
});

describe("crypto withdrawals", () => {
  it("offers only the networks switched on, and none when coin withdrawals are off", () => {
    expect(cryptoWithdrawalOptions(c).map((r) => r.id)).toEqual(["usdt_trc20"]);
    expect(cryptoWithdrawalOptions(normalizeCoinConfig({ ...c, withdrawals: { enabled: false } }))).toEqual([]);
  });

  it("payout details only for an enabled network and an address valid on it", () => {
    expect(cryptoPayoutDetails(c, "usdt_trc20", ` ${TRON} `)).toMatchObject({ rail: "usdt_trc20", asset: "USDT", chain: "TRON", address: TRON, accountNumber: TRON });
    // teeth: a network that's off, an unknown one, another chain's address
    expect(cryptoPayoutDetails(c, "usdc_polygon", EVM)).toBeNull();
    expect(cryptoPayoutDetails(c, "btc", TRON)).toBeNull();
    expect(cryptoPayoutDetails(c, "usdt_trc20", EVM)).toBeNull();
  });

  it("mark sent: approves, then completes with the chain and the normalised hash", async () => {
    const out = await markCryptoWithdrawalSent({ id: ID, adminId: "admin", txHash: HEX.toUpperCase() });
    expect(out).toEqual({ ok: true, txHash: HEX });
    expect(resolve.mock.calls.map(([i]) => i.status)).toEqual(["approved", "completed"]);
    expect(resolve.mock.calls[1]![0].payoutReference).toBe(`TRON:${HEX}`);
  });

  it("refuses a bank withdrawal, another chain's hash, a finished one, and a transaction already recorded elsewhere — before anything moves", async () => {
    row = { ...row!, payout_method: "paystack" };
    expect(await markCryptoWithdrawalSent({ id: ID, adminId: "a", txHash: HEX })).toMatchObject({ ok: false, status: 409 });
    row = { ...row!, payout_method: "crypto" };
    expect(await markCryptoWithdrawalSent({ id: ID, adminId: "a", txHash: "not-a-hash" })).toMatchObject({ ok: false, status: 400 });
    row = { ...row!, status: "completed" };
    expect(await markCryptoWithdrawalSent({ id: ID, adminId: "a", txHash: HEX })).toMatchObject({ ok: false, status: 409 });
    row = { ...row!, status: "approved" };
    usedBy = [{ id: "other" }];
    expect(await markCryptoWithdrawalSent({ id: ID, adminId: "a", txHash: HEX })).toMatchObject({ ok: false, error: expect.stringContaining("another withdrawal") });
    expect(resolve).not.toHaveBeenCalled();
  });
});
