import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { COIN_DEFAULTS, normalizeCoinConfig, versionCoinConfig } from "@/lib/coin/config";
import { CRYPTO_RAILS, cryptoRail, depositRails, explorerTxUrl, isValidCryptoAddress, normalizeCryptoConfig, normalizeTxHash, withdrawalRails } from "@/lib/crypto/rails";

const TRON = "TQrZ8tKfjW7RkJvFzv5j8yW2v3o7k1nXhq";
const EVM = "0x2f1b6e5b2d3c4a5e6f708192a3b4c5d6e7f80912";
const SOL = "7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV";
const HEX = "ab".repeat(32);

describe("stablecoin rails (0319)", () => {
  it("only dollar stablecoins, each rail id unique", () => {
    expect(new Set(CRYPTO_RAILS.map((r) => r.asset))).toEqual(new Set(["USDT", "USDC"]));
    expect(new Set(CRYPTO_RAILS.map((r) => r.id)).size).toBe(CRYPTO_RAILS.length);
  });

  it("the chains and coins match the database's own checks — and the reference format", () => {
    const sql = readFileSync("supabase/migrations/0319_crypto_coin_deposits.sql", "utf8");
    const chains = sql.match(/crypto_deposit_claims_chain_chk check \(chain in \(([^)]+)\)\)/)?.[1];
    const assets = sql.match(/crypto_deposit_claims_asset_chk check \(asset in \(([^)]+)\)\)/)?.[1];
    expect(chains, "the chain check moved").toBeTruthy();
    for (const r of CRYPTO_RAILS) {
      expect(chains, r.id).toContain(`'${r.chain}'`);
      expect(assets, r.id).toContain(`'${r.asset}'`);
      expect(r.id, "rail ids must pass crypto_deposit_claims_rail_chk").toMatch(/^[a-z0-9_]{3,40}$/);
    }
    expect(readFileSync("lib/crypto/deposits.ts", "utf8")).toContain("frenz_coin_dep_cx_${randomUUID()}");
    expect(sql).toContain("'^frenz_coin_dep_cx_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'");
  });

  it("validates an address for its own chain only", () => {
    expect(isValidCryptoAddress("TRON", TRON)).toBe(true);
    expect(isValidCryptoAddress("BSC", EVM)).toBe(true);
    expect(isValidCryptoAddress("SOL", SOL)).toBe(true);
    // teeth: the wrong chain's address, a truncated one, junk
    expect(isValidCryptoAddress("TRON", EVM)).toBe(false);
    expect(isValidCryptoAddress("BSC", TRON)).toBe(false);
    expect(isValidCryptoAddress("ETH", EVM.slice(0, 41))).toBe(false);
    expect(isValidCryptoAddress("SOL", "0OIl" + SOL.slice(4))).toBe(false);
    expect(isValidCryptoAddress("TRON", null)).toBe(false);
  });

  it("normalises a transaction hash so one transaction is one value (the unique index depends on it)", () => {
    expect(normalizeTxHash("BSC", `0x${HEX.toUpperCase()}`)).toBe(HEX);
    expect(normalizeTxHash("BSC", HEX)).toBe(HEX);
    expect(normalizeTxHash("TRON", ` ${HEX.toUpperCase()} `)).toBe(HEX);
    // a base58 Solana signature (no 0, O, I or l), 88 characters
    const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    const sig = Array.from({ length: 88 }, (_, i) => B58[(i * 7) % B58.length]).join("");
    expect(normalizeTxHash("SOL", sig)).toBe(sig);
    // teeth: wrong length, wrong alphabet, a TRON hash on Solana
    expect(normalizeTxHash("BSC", HEX.slice(2))).toBeNull();
    expect(normalizeTxHash("ETH", "zz".repeat(32))).toBeNull();
    expect(normalizeTxHash("SOL", HEX + "0")).toBeNull();
    expect(normalizeTxHash("SOL", sig.slice(0, 80) + "lIO0lIO0")).toBeNull();
    expect(normalizeTxHash("TRON", 42)).toBeNull();
    // what the database accepts (submit_crypto_deposit_tx / crypto_deposit_claims_tx_chk)
    for (const t of [normalizeTxHash("BSC", HEX)!, sig]) expect(t).toMatch(/^[0-9A-Za-z]{32,128}$/);
  });

  it("the explorer link adds 0x back on EVM chains and none on TRON", () => {
    expect(explorerTxUrl(cryptoRail("usdt_bep20")!, HEX)).toBe(`https://bscscan.com/tx/0x${HEX}`);
    expect(explorerTxUrl(cryptoRail("usdt_trc20")!, HEX)).toBe(`https://tronscan.org/#/transaction/${HEX}`);
  });
});

describe("the admin's crypto settings", () => {
  it("off by default: no rail offered, no address", () => {
    const c = normalizeCryptoConfig(undefined);
    expect(c.deposits).toBe(false);
    expect(c.withdrawals).toBe(false);
    expect(depositRails(c)).toEqual([]);
    expect(COIN_DEFAULTS.crypto.deposits).toBe(false);
  });

  it("a rail is offered for deposits only when switched on WITH a valid address, and crypto deposits are on", () => {
    const c = normalizeCryptoConfig({ deposits: true, rails: { usdt_trc20: { address: TRON, deposits: true }, usdt_bep20: { address: "", deposits: true }, usdc_sol: { address: SOL, deposits: false } } });
    expect(depositRails(c).map((r) => r.id)).toEqual(["usdt_trc20"]);
    expect(depositRails({ ...c, deposits: false })).toEqual([]);
  });

  it("an address invalid for its chain is blanked (never stored half-right) and can't take deposits", () => {
    const c = normalizeCryptoConfig({ deposits: true, rails: { usdt_trc20: { address: EVM, deposits: true } } });
    expect(c.rails.usdt_trc20).toEqual({ address: "", deposits: false, withdrawals: false });
  });

  it("unknown rails are dropped; the expiry is clamped to 1–168 hours", () => {
    const c = normalizeCryptoConfig({ expiryHours: 999, rails: { btc_mainnet: { address: "x", deposits: true } } });
    expect(Object.keys(c.rails).sort()).toEqual(CRYPTO_RAILS.map((r) => r.id).sort());
    expect(c.expiryHours).toBe(168);
    expect(normalizeCryptoConfig({ expiryHours: 0 }).expiryHours).toBe(1);
  });

  it("withdrawal rails need no address of ours", () => {
    expect(withdrawalRails(normalizeCryptoConfig({ withdrawals: true, rails: { usdc_polygon: { withdrawals: true } } })).map((r) => r.id)).toEqual(["usdc_polygon"]);
  });

  it("changing an address bumps the coin settings version (it moves money) — teeth: a no-op save doesn't", () => {
    const before = normalizeCoinConfig({ crypto: { deposits: true, rails: { usdt_trc20: { address: TRON, deposits: true } } } });
    const changed = normalizeCoinConfig({ crypto: { deposits: true, rails: { usdt_trc20: { address: "TJ" + TRON.slice(2), deposits: true } } } });
    expect(versionCoinConfig(before, changed).version).toBe(before.version + 1);
    expect(versionCoinConfig(before, before).version).toBe(before.version);
  });
});
