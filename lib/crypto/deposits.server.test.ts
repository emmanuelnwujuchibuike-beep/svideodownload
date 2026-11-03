import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  0319 — beginCryptoDeposit / submitCryptoDepositTx in front of the database: the ADDRESS comes from the admin's settings
  (never the browser), only a rail the admin switched on is opened, the deposit rules go to SQL, and a hash is normalised
  for the claim's chain before it is stored. The SQL itself is proven in supabase/tests/0319_crypto_coin_deposits.pglite.mjs.
*/

const rpc = vi.fn();
let claimRow: Record<string, unknown> | null = null;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/coin/notify", () => ({ notifyCoin: vi.fn(async () => true), notifyCoinAdmins: vi.fn(async () => true), coinMemberLabel: vi.fn(async () => "M") }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) => rpc(name, args),
    from: () => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: claimRow, error: null }) };
      return q;
    },
  }),
}));

const { normalizeCoinConfig } = await import("@/lib/coin/config");
const { beginCryptoDeposit, cryptoDepositOptions, submitCryptoDepositTx } = await import("@/lib/crypto/deposits");

const TRON = "TQrZ8tKfjW7RkJvFzv5j8yW2v3o7k1nXhq";
const EVM = "0x2f1b6e5b2d3c4a5e6f708192a3b4c5d6e7f80912";
const USER = "00000000-0000-4000-8000-000000000001";
const config = (over: Record<string, unknown> = {}) =>
  normalizeCoinConfig({ enabled: true, deposits: { enabled: true, holdHours: 1, minCents: 100, maxCents: 500_000 }, crypto: { deposits: true, expiryHours: 12, rails: { usdt_trc20: { address: TRON, deposits: true }, usdt_bep20: { address: EVM, deposits: false } } }, ...over });

beforeEach(() => {
  rpc.mockReset();
  claimRow = null;
});

describe("crypto deposits — what reaches the database", () => {
  it("offers only the rails switched on with an address, and nothing when Frenz Coin deposits are off", () => {
    expect(cryptoDepositOptions(config()).map((r) => r.id)).toEqual(["usdt_trc20"]);
    expect(cryptoDepositOptions(config({ enabled: false }))).toEqual([]);
    expect(cryptoDepositOptions(config({ deposits: { enabled: false } }))).toEqual([]);
  });

  it("opens with OUR address from the settings, the rail's chain and coin, the rules and the expiry", async () => {
    rpc.mockResolvedValueOnce({ data: { ok: true, reference: "r" }, error: null });
    claimRow = { reference: "frenz_coin_dep_cx_x", user_id: USER, rail: "usdt_trc20", asset: "USDT", chain: "TRON", address: TRON, amount_cents: 2500, tx_hash: null, status: "awaiting_payment", expires_at: "2026-11-04T00:00:00Z", submitted_at: null, credited_cents: null, reviewed_at: null, review_note: null, created_at: "2026-11-03T00:00:00Z" };
    const out = await beginCryptoDeposit({ userId: USER, amountCents: 2500, idempotencyKey: "dep_0123456789", railId: "usdt_trc20", config: config() });
    expect(out).toMatchObject({ ok: true, deposit: { address: TRON, sendText: "25.00 USDT", status: "awaiting_payment" } });
    const [name, args] = rpc.mock.calls[0]!;
    expect(name).toBe("begin_crypto_deposit");
    expect(args).toMatchObject({ p_user: USER, p_amount_cents: 2500, p_rail: "usdt_trc20", p_asset: "USDT", p_chain: "TRON", p_address: TRON, p_expiry_hours: 12, p_rules: { enabled: true, minCents: 100, maxCents: 500_000 } });
    expect(String(args.p_reference)).toMatch(/^frenz_coin_dep_cx_[0-9a-f-]{36}$/);
  });

  it("refuses a rail the admin hasn't switched on (no database call) — even one with an address", async () => {
    expect(await beginCryptoDeposit({ userId: USER, amountCents: 2500, idempotencyKey: "dep_0123456789", railId: "usdt_bep20", config: config() })).toMatchObject({ ok: false, reason: "rail_unavailable" });
    expect(await beginCryptoDeposit({ userId: USER, amountCents: 2500, idempotencyKey: "dep_0123456789", railId: "btc", config: config() })).toMatchObject({ ok: false, reason: "rail_unavailable" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses when crypto deposits are off, and an amount outside the limits, before the database", async () => {
    expect(await beginCryptoDeposit({ userId: USER, amountCents: 2500, idempotencyKey: "dep_0123456789", railId: "usdt_trc20", config: config({ crypto: { deposits: false } }) })).toMatchObject({ ok: false, reason: "disabled" });
    expect(await beginCryptoDeposit({ userId: USER, amountCents: 50, idempotencyKey: "dep_0123456789", railId: "usdt_trc20", config: config() })).toMatchObject({ ok: false, reason: "amount_out_of_range" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("an open deposit is handed back instead of a second one", async () => {
    rpc.mockResolvedValueOnce({ data: { ok: false, reason: "open", reference: "frenz_coin_dep_cx_open" }, error: null });
    claimRow = { reference: "frenz_coin_dep_cx_open", user_id: USER, rail: "usdt_trc20", asset: "USDT", chain: "TRON", address: TRON, amount_cents: 1000, tx_hash: null, status: "awaiting_payment", expires_at: "x", submitted_at: null, credited_cents: null, reviewed_at: null, review_note: null, created_at: "x" };
    expect(await beginCryptoDeposit({ userId: USER, amountCents: 2500, idempotencyKey: "dep_9999999999", railId: "usdt_trc20", config: config() })).toMatchObject({ ok: true, reused: true, deposit: { reference: "frenz_coin_dep_cx_open", amountCents: 1000 } });
  });

  it("stores the transaction hash normalised for the claim's chain, and refuses one that isn't a hash there", async () => {
    const ref = "frenz_coin_dep_cx_00000000-0000-4000-8000-000000000001";
    claimRow = { reference: ref, user_id: USER, rail: "usdt_bep20", asset: "USDT", chain: "BSC", address: EVM, amount_cents: 1000, tx_hash: null, status: "awaiting_payment", expires_at: "x", submitted_at: null, credited_cents: null, reviewed_at: null, review_note: null, created_at: "x" };
    rpc.mockResolvedValueOnce({ data: { ok: true, status: "submitted" }, error: null });
    await submitCryptoDepositTx({ userId: USER, reference: ref, txHash: `0x${"AB".repeat(32)}` });
    expect(rpc).toHaveBeenCalledWith("submit_crypto_deposit_tx", { p_user: USER, p_reference: ref, p_tx_hash: "ab".repeat(32) });
    rpc.mockClear();
    expect(await submitCryptoDepositTx({ userId: USER, reference: ref, txHash: "TQrZ8t…not a hash" })).toMatchObject({ ok: false, reason: "invalid" });
    expect(rpc).not.toHaveBeenCalled();
  });
});
