import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { AdCatalog } from "@/lib/ads-platform/offer";
import { STUDIO_FULL_PROMOTION_ID } from "@/lib/ads-platform/studio";

import { buildPlacements, fromCpm, liveOffers, usd } from "./data";

const NOW = Date.parse("2026-12-04T12:00:00Z");

function catalog(over: Partial<AdCatalog> = {}): AdCatalog {
  return {
    v: 1,
    at: "2026-12-04T12:00:00Z",
    settings: { ads_enabled: true, applications_open: true, multi_placement_enabled: false, max_placements_per_application: 1, display_currency: "USD", default_slot_count: 10, fixed_enabled: true, views_enabled: true, views_rate_per_1000_minor: 30, views_min_target: 5000, views_max_target: 1_000_000, views_target_step: 1000, views_volume_discounts: [{ min_views: 50000, percent: 5 }] },
    formats: [{ code: "CONTENT_BANNER", name: "In-page banner", description: null, recommendation: null, media_types: ["image"], width: 1200, height: 628, rotation_seconds: 8, max_duration_seconds: null, max_file_bytes: 2_000_000, max_width: 4000, max_height: 4000, min_width: 600, min_height: 314, aspect_ratio: null, aspect_tolerance: 0, delivery_long_edge: 1600, image_quality: 80, max_upload_bytes: null }],
    placements: [
      { code: "feed_banner", name: "Feed", description: "Between posts.", format_code: "CONTENT_BANNER", page_scope: ["feed"], views_enabled: false },
      { code: "all_slots", name: "All slots", description: "Everywhere.", format_code: "CONTENT_BANNER", page_scope: ["all_pages"], views_enabled: true, views_rate_per_1000_minor: 100 },
      { code: "orphan", name: "No format", description: null, format_code: "MISSING", page_scope: ["feed"] },
      { code: "unpriced", name: "Unpriced", description: null, format_code: "CONTENT_BANNER", page_scope: ["feed"], views_enabled: false },
    ],
    durations: [
      { id: "d7", name: "7 days", days: 7 },
      { id: "d14", name: "14 days", days: 14 },
    ],
    prices: [
      { placement_code: "feed_banner", duration_id: "d7", currency: "USD", price_minor: 1499 },
      { placement_code: "feed_banner", duration_id: "d14", currency: "USD", price_minor: 1299 },
      { placement_code: "all_slots", duration_id: "d7", currency: "USD", price_minor: 1999 },
    ],
    promotions: [
      { id: "p50", name: "Half price", description: "Set from Admin", placement_code: null, duration_id: null, extra_days: 0, discount_percent: 50, ends_at: null, created_at: "2026-12-01T00:00:00Z" },
      { id: "old", name: "Expired", description: null, placement_code: null, duration_id: null, extra_days: 0, discount_percent: 70, ends_at: "2026-11-01T00:00:00Z", created_at: "2026-10-01T00:00:00Z" },
      { id: STUDIO_FULL_PROMOTION_ID, name: "Studio is full", description: null, placement_code: "all_slots", duration_id: null, extra_days: 0, discount_percent: 20, ends_at: null, created_at: "2026-12-04T00:00:00Z" },
      { id: "unsold", name: "On a length not on sale", description: null, placement_code: "all_slots", duration_id: "d14", extra_days: 2, discount_percent: 60, ends_at: null, created_at: "2026-12-01T00:00:00Z" },
      { id: "gone", name: "For a removed slot", description: null, placement_code: "removed_slot", duration_id: null, extra_days: 3, discount_percent: 0, ends_at: null, created_at: "2026-12-01T00:00:00Z" },
    ],
    ...over,
  };
}

describe("ad site: placements from the live catalog", () => {
  it("lists only what is really on sale, All slots first, with the live promotion applied the way the quote applies it", () => {
    const ps = buildPlacements(catalog(), { feed_banner: 42 }, NOW);
    expect(ps.map((p) => p.code)).toEqual(["all_slots", "feed_banner"]);
    const feed = ps.find((p) => p.code === "feed_banner")!;
    // shortest first; 50% off; the expired 70% never applies
    expect(feed.packages.map((k) => [k.days, k.list, k.price, k.discountPercent])).toEqual([
      [7, 1499, 750, 50],
      [14, 1299, 650, 50],
    ]);
    expect(feed.cpmMinor).toBeNull();
    expect(feed.reachPercent).toBe(42);
    expect(feed.where).toEqual(["The Feed"]);
    // the placement's own CPM rate wins over the default
    expect(ps.find((p) => p.code === "all_slots")!.cpmMinor).toBe(100);
    expect(fromCpm(ps)).toBe(100);
  });

  it("a 0% reach is left out, never printed (it means the pages aren't measured yet)", () => {
    const ps = buildPlacements(catalog(), { feed_banner: 0, all_slots: 100 }, NOW);
    expect(ps.find((p) => p.code === "feed_banner")!.reachPercent).toBeNull();
    expect(ps.find((p) => p.code === "all_slots")!.reachPercent).toBe(100);
  });

  it("teeth: fixed sales switched off leaves no package; views off leaves no CPM", () => {
    const c = catalog();
    const off = buildPlacements({ ...c, settings: { ...c.settings, fixed_enabled: false } }, null, NOW);
    expect(off.every((p) => p.packages.length === 0)).toBe(true);
    expect(off.map((p) => p.code)).toEqual(["all_slots"]);
    expect(buildPlacements({ ...c, settings: { ...c.settings, views_enabled: false } }, null, NOW).every((p) => p.cpmMinor === null)).toBe(true);
  });

  it("offers: live ones only, never the automatic Studio price drop, a removed slot's or one on a package nobody sells, never the admin's own note", () => {
    const offers = liveOffers(catalog(), NOW);
    expect(offers.map((o) => o.id)).toEqual(["p50"]);
    expect(offers[0]).toMatchObject({ discountPercent: 50, placementName: null, durationName: null, description: null });
  });

  it("formats dollars without inventing precision", () => {
    expect(usd(30)).toBe("$0.30");
    expect(usd(1200)).toBe("$12");
    expect(usd(1999)).toBe("$19.99");
  });
});
