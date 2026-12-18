import { describe, expect, it, vi } from "vitest";

import { buildCoinPatch, formFromConfig } from "@/features/admin/frenz-coin/coin-admin-logic";

import { coinBuyMinorPerUsd, COIN_DEFAULTS, normalizeCoinConfig, versionCoinConfig } from "./config";

/* Owner 2026-12-18: an admin-set BUYING rate (naira per $1 on a top-up) beside the selling (payout) rate. */

describe("the Frenz Coin buying rate", () => {
  it("is the market rate unless the admin set a fixed one", () => {
    expect(normalizeCoinConfig({}).buyRate).toEqual({ source: "market", minorPerUsd: null });
    expect(coinBuyMinorPerUsd(normalizeCoinConfig({ buyRate: { source: "fixed", minorPerUsd: 165_000 } }))).toBe(165_000);
    // fixed but no rate, or a rate while on market: the market rate
    expect(coinBuyMinorPerUsd(normalizeCoinConfig({ buyRate: { source: "fixed", minorPerUsd: null } }))).toBeNull();
    expect(coinBuyMinorPerUsd(normalizeCoinConfig({ buyRate: { source: "market", minorPerUsd: 165_000 } }))).toBeNull();
    // never a fraction, a negative or a string
    for (const bad of [1.5, -1, "165000", 0]) expect(normalizeCoinConfig({ buyRate: { source: "fixed", minorPerUsd: bad } }).buyRate.minorPerUsd).toBeNull();
  });

  it("changing it bumps the money version", () => {
    const a = normalizeCoinConfig({ version: 4 });
    const b = normalizeCoinConfig({ version: 4, buyRate: { source: "fixed", minorPerUsd: 165_000 } });
    expect(versionCoinConfig(a, b).version).toBe(5);
    expect(versionCoinConfig(a, a).version).toBe(4);
  });

  it("the admin form sends it and refuses a fixed rate with no number", () => {
    const cur = COIN_DEFAULTS;
    const form = formFromConfig(cur);
    const ok = buildCoinPatch({ ...form, buyRate: { source: "fixed", nairaPerUsd: "1650" } }, cur);
    expect(ok.ok && ok.patch.buyRate).toEqual({ source: "fixed", minorPerUsd: 165_000 });
    const bad = buildCoinPatch({ ...form, buyRate: { source: "fixed", nairaPerUsd: "" } }, cur);
    expect(bad.ok).toBe(false);
  });
});

describe("a Bachs naira checkout", () => {
  it("charges at the fixed rate when one is given, without asking the market", async () => {
    const market = vi.fn(async () => ({ minorPerUsd: 999_999 }));
    vi.doMock("@/lib/ai/character-replace/fx-rate-server", () => ({ resolveCheckoutRate: market }));
    vi.doMock("@/lib/landing/settings", () => ({ getLandingSettings: async () => ({ frenzAiCharacterReplace: { recharge: {} } }) }));
    vi.doMock("server-only", () => ({}));
    const { bachsChargeFor } = await import("@/lib/bachs/charge");
    const fixed = await bachsChargeFor(1_000, "NG", { minorPerUsd: 165_000, cardUsd: false });
    expect(fixed).toMatchObject({ ok: true, currency: "NGN", amountMinor: 1_650_000, fxMinorPerUsd: 165_000 });
    expect(market).not.toHaveBeenCalled();
    const live = await bachsChargeFor(1_000, "NG", { cardUsd: false });
    expect(live).toMatchObject({ ok: true, fxMinorPerUsd: 999_999 });
    expect(market).toHaveBeenCalledTimes(1);
  });
});
