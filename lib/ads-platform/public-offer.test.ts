import { describe, expect, it } from "vitest";

import type { AdCatalog } from "./offer";
import { cheapestTwoDays, compactCount, estimateMonthlyReach, MIN_ACTIVE_VISITORS, perDayCents, priceSheet, publicAudience, trialLine, usdc, type AudienceRow } from "./public-offer";

const cat = (over: Partial<AdCatalog["settings"]> = {}): AdCatalog =>
  ({
    v: 1,
    settings: { ads_enabled: true, applications_open: true, display_currency: "USD", ...over },
    formats: [{ code: "CARD", name: "Card" }],
    placements: [
      { code: "feed_banner", name: "Feed", format_code: "CARD", page_scope: ["feed"] },
      { code: "history_grid", name: "History grid", format_code: "CARD", page_scope: ["history"] },
      { code: "reels_banner", name: "Reels", format_code: "CARD", page_scope: ["reels"] },
      { code: "ghost", name: "Format off", format_code: "OFF", page_scope: [] },
    ],
    durations: [{ id: "d1", name: "1 day", days: 1 }, { id: "d2", name: "2 days", days: 2 }, { id: "d7", name: "7 days", days: 7 }, { id: "d30", name: "30 days", days: 30 }],
    prices: [
      { placement_code: "feed_banner", duration_id: "d1", currency: "USD", price_minor: 200 },
      { placement_code: "feed_banner", duration_id: "d2", currency: "USD", price_minor: 600 },
      { placement_code: "feed_banner", duration_id: "d30", currency: "USD", price_minor: 4000 },
      { placement_code: "history_grid", duration_id: "d2", currency: "USD", price_minor: 800 },
      { placement_code: "ghost", duration_id: "d2", currency: "USD", price_minor: 1 },
    ],
    promotions: [],
  }) as unknown as AdCatalog;

describe("the price sheet is the live catalog", () => {
  it("the 'from' price is the real lowest per-day price, rounded UP so it is never an understatement", () => {
    const s = priceSheet(cat());
    expect(s.fromPerDayCents).toBe(134); // $40 / 30 days = $1.3333…
    expect(usdc(s.fromPerDayCents!)).toBe("$1.34");
    expect(perDayCents(4000, 30)).toBe(134);
  });

  it("an unpriced slot and a switched-off format aren't listed", () => {
    const codes = priceSheet(cat()).rows.map((r) => r.code);
    expect(codes).toEqual(["feed_banner", "history_grid"]);
  });

  it("budgets are the package totals, and a length this slot doesn't sell is null", () => {
    const feed = priceSheet(cat()).rows.find((r) => r.code === "feed_banner")!;
    expect(feed.budgets).toEqual([{ days: 2, totalCents: 600 }, { days: 7, totalCents: null }, { days: 30, totalCents: 4000 }]);
  });

  it("nothing on sale says nothing (no invented price)", () => {
    expect(priceSheet(cat({ ads_enabled: false })).fromPerDayCents).toBeNull();
    expect(priceSheet(null).rows).toEqual([]);
    // our pages are USD only: a catalog in another currency isn't printed as dollars
    expect(priceSheet(cat({ display_currency: "NGN" })).rows).toEqual([]);
  });
});

describe("the trial's promise is only as big as the credit", () => {
  it("says 2 days free only when the credit really covers 2 days", () => {
    expect(trialLine(800, 800)).toBe("Your first 2 days are free.");
    expect(trialLine(800, 600)).toBe("Your first 2 days are free.");
    expect(trialLine(800, 1500)).toBe("Your first $8.00 is free.");
    expect(trialLine(800, null)).toBe("Your first $8.00 is free.");
  });

  it("no credit, no promise", () => {
    expect(trialLine(0, 400)).toBeNull();
  });

  it("the page-level promise is measured against the cheapest 2-day package", () => {
    expect(cheapestTwoDays(priceSheet(cat()))).toBe(600);
    expect(cheapestTwoDays(priceSheet(null))).toBeNull();
  });
});

const row = (over: Partial<AudienceRow> = {}): AudienceRow => ({
  active_visitors_30d: 5000, views_30d: 45000, views_daily: 1500, location_views: 1000, computed_at: "2026-11-06T00:00:00Z",
  countries: [{ code: "NG", views: 600 }, { code: "GH", views: 300 }, { code: "XX", views: 5 }],
  cities: [{ country: "NG", region: "LA", city: "Lagos", views: 400 }, { country: "NG", region: "FC", city: "Abuja", views: 100 }, { country: "GH", region: null, city: "Tiny", views: 3 }],
  ...over,
});

describe("an audience figure too small to show well is hidden", () => {
  it("real numbers show as they are", () => {
    const a = publicAudience(row());
    expect(a).toMatchObject({ activeVisitors: 5000, dailyViews: 1500, monthlyViews: 45000, located: true });
  });

  it("each figure hides on its own (teeth)", () => {
    expect(publicAudience(row({ active_visitors_30d: MIN_ACTIVE_VISITORS - 1 })).activeVisitors).toBeNull();
    expect(publicAudience(row({ views_daily: 199 })).dailyViews).toBeNull();
    expect(publicAudience(row({ views_30d: 4999 })).monthlyViews).toBeNull();
    expect(publicAudience(row({ views_daily: 199 })).activeVisitors).toBe(5000);
  });

  it("too few located views names no place", () => {
    const a = publicAudience(row({ location_views: 299 }));
    expect(a.topCountries).toEqual([]);
    expect(a.topCities).toEqual([]);
    expect(a.located).toBe(false);
  });

  it("a place with few views isn't named, and shares come from located views", () => {
    const a = publicAudience(row());
    expect(a.topCountries).toEqual([{ code: "NG", share: 60 }, { code: "GH", share: 30 }]);
    expect(a.topCities.map((c) => c.city)).toEqual(["Lagos", "Abuja"]);
  });

  it("no row at all shows nothing", () => {
    expect(publicAudience(null)).toMatchObject({ activeVisitors: null, dailyViews: null, topCountries: [] });
  });

  it("at most 5 places on the page", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ code: `A${i}`, views: 100 }));
    expect(publicAudience(row({ countries: many })).topCountries).toHaveLength(5);
  });
});

describe("the reach estimate rests on real numbers or isn't shown", () => {
  const audience = publicAudience(row());

  it("all locations: monthly views × the slot's measured reach", () => {
    expect(estimateMonthlyReach({ audience, slotReachPercent: 50, targets: [] })).toBe(22500);
  });

  it("a country takes its share, and a city its smaller one", () => {
    expect(estimateMonthlyReach({ audience, slotReachPercent: 50, targets: [{ country: "NG" }] })).toBe(13500);
    expect(estimateMonthlyReach({ audience, slotReachPercent: 50, targets: [{ country: "NG", city: "Lagos" }] })).toBe(9000);
  });

  it("a city inside a chosen country isn't counted twice", () => {
    expect(estimateMonthlyReach({ audience, slotReachPercent: 50, targets: [{ country: "NG" }, { country: "NG", city: "Lagos" }] })).toBe(13500);
  });

  it("a state adds up its known cities", () => {
    expect(estimateMonthlyReach({ audience, slotReachPercent: 100, targets: [{ country: "NG", region: "LA" }] })).toBe(18000);
  });

  it("nothing known: no estimate", () => {
    expect(estimateMonthlyReach({ audience, slotReachPercent: null, targets: [] })).toBeNull();
    expect(estimateMonthlyReach({ audience: publicAudience(null), slotReachPercent: 50, targets: [] })).toBeNull();
    expect(estimateMonthlyReach({ audience: publicAudience(row({ location_views: 0 })), slotReachPercent: 50, targets: [{ country: "NG" }] })).toBeNull();
  });
});

describe("counts", () => {
  it("round down, never up", () => {
    expect(compactCount(9999)).toBe("9,999");
    expect(compactCount(12_499)).toBe("12.4K");
    expect(compactCount(1_999_999)).toBe("1.9M");
  });
});
