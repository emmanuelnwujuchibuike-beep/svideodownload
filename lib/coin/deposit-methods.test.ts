import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { COIN_DEFAULTS, normalizeCoinConfig, versionCoinConfig } from "./config";

// Owner, 2026-11-29: "turn off certain Frenz Coin deposit methods like Flutterwave or Paystack, and when turned off it
// doesn't show on the deposit list". (The list and the deposit route: lib/coin/deposits.server.test.ts.)
describe("Frenz Coin deposit methods", () => {
  it("both on by default (the deposit page offered both before the switch existed)", () => {
    expect(normalizeCoinConfig(null).depositMethods).toEqual({ korapay: true, flutterwave: true, paystack: true });
    expect(COIN_DEFAULTS.depositMethods).toEqual({ korapay: true, flutterwave: true, paystack: true });
  });

  it("an admin's off is kept; anything that is not a yes/no falls back to on", () => {
    expect(normalizeCoinConfig({ depositMethods: { paystack: false } }).depositMethods).toEqual({ korapay: true, flutterwave: true, paystack: false });
    expect(normalizeCoinConfig({ depositMethods: { flutterwave: false, paystack: false } }).depositMethods).toEqual({ korapay: true, flutterwave: false, paystack: false });
    expect(normalizeCoinConfig({ depositMethods: { flutterwave: "no" } }).depositMethods.flutterwave).toBe(true);
    // teeth: a broken normaliser that ignored the stored value would fail here
    expect(normalizeCoinConfig({ depositMethods: { paystack: false } }).depositMethods.paystack).not.toBe(true);
  });

  it("switching a method prices nothing — the money version does not move", () => {
    const a = normalizeCoinConfig({ version: 4 });
    const b = normalizeCoinConfig({ version: 4, depositMethods: { paystack: false } });
    expect(versionCoinConfig(a, b).version).toBe(4);
  });

  it("the admin route accepts it, and it has its own tab in Admin → Frenz Coin", () => {
    expect(readFileSync("app/api/admin/landing/route.ts", "utf8")).toContain("depositMethods: z.object({ korapay: z.boolean().optional(), flutterwave: z.boolean().optional(), paystack: z.boolean().optional() }).strict().optional(),");
    const console = readFileSync("features/admin/frenz-coin/coin-admin-console.tsx", "utf8");
    expect(console).toContain('{ id: "methods", label: "Deposit methods" },');
    expect(console).toContain('{t.id === "methods" ? <CoinDepositMethodsPanel');
    expect(readFileSync("features/admin/frenz-coin/coin-deposit-methods.tsx", "utf8")).toContain('{ frenzCoin: { depositMethods: { [id]: v } } }');
    // 2026-12-11: the Africa card switch (stored as korapay) now opens Bachs — the deposit route AND the deposit page both obey it
    const deposits = readFileSync("lib/coin/deposits.ts", "utf8");
    expect(deposits).toContain("return bachsEnabled() && config.depositMethods.korapay;");
    expect(deposits).toContain('if (!coinDepositCardAvailable(c)) return fail(503, "rail_unavailable"');
    expect(readFileSync("app/(app)/wallet/deposit/page.tsx", "utf8")).toContain("coinDepositCardAvailable(settings.frenzCoin)");
  });

  it("2026-12-11: an admin's Korapay off is kept, and a broken value falls back to on", () => {
    expect(normalizeCoinConfig({ depositMethods: { korapay: false } }).depositMethods.korapay).toBe(false);
    expect(normalizeCoinConfig({ depositMethods: { korapay: "off" } }).depositMethods.korapay).toBe(true);
  });
});
