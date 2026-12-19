import { describe, expect, it } from "vitest";

import { appClientOf, appExclusive } from "./app-offer";

const bounds = { minPriceCents: 100, maxPriceCents: 10000, purchaseFeePercent: 10, withdrawalFeePercent: 5 };
const option = { months: 1 as const, periodDays: 30, regularCents: 500, regularTotalCents: 550, priceCents: 500, feeCents: 50, totalCents: 550, effectiveMonthlyCents: 500, savingsCents: 0, savingsPercent: 0, promotion: null };
const priced = { creatorName: "A", signedIn: true, bounds, settings: null, quote: { priceCents: 500, feeCents: 50, totalCents: 550, feePercent: 10, periodDays: 30, options: [option] } };

describe("the app's Exclusive card", () => {
  it("sends the price and durations to Android", () => {
    const a = appExclusive(priced, "android", false)!;
    expect(a.sellable).toBe(true);
    expect(a.quote?.totalCents).toBe(550);
    expect(a.quote?.options).toEqual([{ months: 1, totalCents: 550, regularTotalCents: 550, savingsPercent: 0, promotion: null }]);
  });

  it("never sends a price to the iPhone app (App Review 3.1.1)", () => {
    const a = appExclusive(priced, "ios", false)!;
    expect(a.sellable).toBe(false);
    expect(a.quote).toBeNull();
    expect(JSON.stringify(a)).not.toMatch(/550|500/);
  });

  it("inquiry creators offer Inquire on every app, with no price", () => {
    const a = appExclusive({ ...priced, quote: null, inquiry: true }, "android", false)!;
    expect(a).toMatchObject({ inquiry: true, sellable: false, quote: null });
  });

  it("no tab, no card; the owner gets their settings", () => {
    expect(appExclusive(null, "android", false)).toBeNull();
    const settings = { priceCents: 500, active: true, setupStep: 4, setupCompleted: true, pricingMode: "price" as const };
    expect(appExclusive({ ...priced, settings }, "ios", true)?.owner?.settings).toBe(settings);
    expect(appExclusive({ ...priced, settings: null }, "ios", true)).toBeNull();
  });

  it("reads the client header", () => {
    expect(appClientOf(new Request("https://x", { headers: { "x-client": "ios" } }))).toBe("ios");
    expect(appClientOf(new Request("https://x", { headers: { "x-client": "android" } }))).toBe("android");
    expect(appClientOf(new Request("https://x", { headers: { "x-client": "evil" } }))).toBe("web");
  });
});
