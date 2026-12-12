import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * What a Korapay checkout charges for a dollar price (owner 2026-12-11): naira at the live rate by default, dollars with
 * KORAPAY_CURRENCY=USD. No rate = no checkout — never a guessed one.
 */

let rate: unknown;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/landing/settings", () => ({ getLandingSettings: async () => ({ frenzAiCharacterReplace: { recharge: { checkoutCurrency: "USD", fxMarkupPercent: 0 }, localMinorUnitsPerUsd: 0 } }) }));
const seen: unknown[] = [];
vi.mock("@/lib/ai/character-replace/fx-rate-server", () => ({ resolveCheckoutRate: async (cfg: unknown) => (seen.push(cfg), rate) }));

const { korapayChargeFor, korapayLocalCurrency, korapayMethodsLabel } = await import("./charge");
const { resolveKorapayConfig } = await import("./config");
const NGN = resolveKorapayConfig({ KORAPAY_SECRET_KEY: "sk_test_0123456789abcdef" });
const USD = resolveKorapayConfig({ KORAPAY_SECRET_KEY: "sk_test_0123456789abcdef", KORAPAY_CURRENCY: "USD" });

beforeEach(() => {
  rate = { minorPerUsd: 160_000, marketPerUsd: 1600, markupPercent: 0, source: "live", fetchedAt: null, provider: "test" };
  seen.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("korapayChargeFor", () => {
  it("naira by default: $1.40 at ₦1,600/$ = ₦2,240 = 224,000 kobo, with the rate pinned — asked in NAIRA even if the top-up checkout is set to another currency", async () => {
    expect(await korapayChargeFor(140, null, NGN)).toEqual({ ok: true, currency: "NGN", amountMinor: 224_000, fxMinorPerUsd: 160_000 });
    expect(seen[0]).toMatchObject({ recharge: { checkoutCurrency: "NGN" } });
  });
  it("KORAPAY_CURRENCY=USD: the dollars as they are, no rate asked", async () => {
    expect(await korapayChargeFor(140, null, USD)).toEqual({ ok: true, currency: "USD", amountMinor: 140, fxMinorPerUsd: null });
    expect(seen).toHaveLength(0);
  });
  it("🔴 no rate, a broken rate, a failing lookup or a bad price: no charge — the checkout is never opened on a guess", async () => {
    for (const r of [null, { error: "rate-missing" }, { minorPerUsd: 0 }, { minorPerUsd: 1.5 }]) {
      rate = r;
      expect(await korapayChargeFor(140, null, NGN), JSON.stringify(r)).toEqual({ ok: false });
    }
    rate = Promise.reject(new Error("down"));
    expect(await korapayChargeFor(140, null, NGN)).toEqual({ ok: false });
    for (const c of [0, -5, 1.5, Number.NaN]) expect(await korapayChargeFor(c, null, USD), String(c)).toEqual({ ok: false });
  });
  it("local currency (owner 2026-12-11): a Ghana member is charged in cedis, asked at the cedi rate with no naira manual rate", async () => {
    rate = { minorPerUsd: 1_550, marketPerUsd: 15.5, markupPercent: 0, source: "live", fetchedAt: null, provider: "test" };
    expect(await korapayChargeFor(140, "GH", NGN)).toEqual({ ok: true, currency: "GHS", amountMinor: 2_170, fxMinorPerUsd: 1_550 });
    expect(seen[0]).toMatchObject({ localMinorUnitsPerUsd: 0, recharge: { checkoutCurrency: "GHS" } });
  });
  it("a currency switched off, a zero-decimal currency or an unknown country pays in naira", () => {
    const off = resolveKorapayConfig({ KORAPAY_SECRET_KEY: "sk_test_0123456789abcdef", KORAPAY_LOCAL_CURRENCIES: "NGN,KES" });
    expect(korapayLocalCurrency("GH", off)).toBe("NGN");
    expect(korapayLocalCurrency("KE", off)).toBe("KES");
    expect(korapayLocalCurrency("SN", NGN)).toBe("NGN");
    expect(korapayLocalCurrency(null, NGN)).toBe("NGN");
    expect(korapayLocalCurrency("ZA", NGN)).toBe("ZAR");
  });
  it("names how to pay: mobile money first where it exists", () => {
    expect(korapayMethodsLabel("GHS")).toBe("Mobile money or card");
    expect(korapayMethodsLabel("NGN")).toBe("Card or bank transfer");
  });
});
