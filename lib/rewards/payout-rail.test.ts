import { describe, expect, it } from "vitest";

import { COIN_PAYOUT_PROVIDERS, normalizeCoinConfig } from "@/lib/coin/config";
import { normalizeSubConfig } from "@/lib/rewards/config";

import { coinPayoutRail, DEFAULT_PAYOUT_ROUTE, normalizePayoutRoute, PAYOUT_ROUTE_LABELS, PAYOUT_ROUTES, payoutDestinationCountry } from "./payout-rail";

// owner, 2026-12-11: "withdrawals off Paystack / Flutterwave" — Korapay is the one bank payout route left
describe("withdrawal payout routes", () => {
  it("offers exactly one route — Korapay — and it is the default", () => {
    expect([...PAYOUT_ROUTES]).toEqual(["korapay"]);
    expect(DEFAULT_PAYOUT_ROUTE).toBe("korapay");
    expect(PAYOUT_ROUTE_LABELS.korapay).toMatch(/Korapay/);
    expect([...COIN_PAYOUT_PROVIDERS]).toEqual(["korapay"]);
  });

  it("🔴 every stored value, including the retired Paystack / Flutterwave routes, reads as Korapay (teeth)", () => {
    for (const v of ["flutterwave", "paystack", "flutterwave_paystack_backup", "by_country", undefined, null, "", "FLUTTERWAVE", 1]) expect(normalizePayoutRoute(v)).toBe("korapay");
    expect(normalizeCoinConfig({ payoutProvider: "paystack" }).payoutProvider).toBe("korapay");
    expect(normalizeCoinConfig({ payoutProvider: "by_country" }).payoutProvider).toBe("korapay");
    expect(normalizeSubConfig({ payoutProvider: "flutterwave" }).payoutProvider).toBe("korapay");
  });

  it("a coin payout's rail is Korapay wherever the bank is", () => {
    for (const c of ["NG", "gh", " ZA ", "Ke", "US", "", null, undefined]) expect(coinPayoutRail(c)).toBe("korapay");
  });

  it("the destination: the details' own country, else Nigeria for the Nigerian bank method, else unknown", () => {
    expect(payoutDestinationCountry({ payout_method: "paystack", payout_details: { bankCode: "058" } })).toBe("NG");
    expect(payoutDestinationCountry({ payout_method: "paystack", payout_details: { country: "gh" } })).toBe("GH");
    expect(payoutDestinationCountry({ payout_method: "international", payout_details: { country: "Ghana" } })).toBeNull();
    expect(payoutDestinationCountry({ payout_method: "international", payout_details: null })).toBeNull();
  });
});
