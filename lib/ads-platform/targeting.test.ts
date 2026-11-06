import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { eligibleForPlacement, type ServingSnapshot } from "./eligibility";
import { locationAllowed, MAX_TARGETS, normalizeTargets, targetLabel, type VisitorPlace } from "./targeting";

const lagos: VisitorPlace = { country: "NG", region: "LA", city: "Lagos" };
const abuja: VisitorPlace = { country: "NG", region: "FC", city: "Abuja" };
const nairobi: VisitorPlace = { country: "KE", region: "30", city: "Nairobi" };
const countryOnly: VisitorPlace = { country: "NG", region: null, city: null };

describe("the targeting filter", () => {
  it("no targets means every location, known or not", () => {
    for (const t of [[], null, undefined]) {
      expect(locationAllowed(t, lagos)).toBe(true);
      expect(locationAllowed(t, null)).toBe(true);
    }
  });

  it("a country target matches the whole country and nowhere else", () => {
    const t = [{ country: "NG" }];
    expect(locationAllowed(t, lagos)).toBe(true);
    expect(locationAllowed(t, abuja)).toBe(true);
    expect(locationAllowed(t, nairobi)).toBe(false);
  });

  it("a city target matches only that city, whatever the capitals", () => {
    const t = [{ country: "NG", city: "lagos" }];
    expect(locationAllowed(t, lagos)).toBe(true);
    expect(locationAllowed(t, abuja)).toBe(false);
    // the same city name in another country is another place
    expect(locationAllowed(t, { country: "PT", region: null, city: "Lagos" })).toBe(false);
  });

  it("a region target matches only that region", () => {
    const t = [{ country: "NG", region: "LA" }];
    expect(locationAllowed(t, lagos)).toBe(true);
    expect(locationAllowed(t, abuja)).toBe(false);
  });

  it("any one matching entry is enough", () => {
    const t = [{ country: "GH" }, { country: "KE", city: "Nairobi" }];
    expect(locationAllowed(t, nairobi)).toBe(true);
    expect(locationAllowed(t, lagos)).toBe(false);
  });

  it("it fails closed: an unknown visitor never sees a targeted ad", () => {
    expect(locationAllowed([{ country: "NG" }], null)).toBe(false);
    expect(locationAllowed([{ country: "NG" }], { country: null, region: null, city: null })).toBe(false);
  });

  it("a visitor whose city is unknown does not match a city target, but does match their country", () => {
    expect(locationAllowed([{ country: "NG", city: "Lagos" }], countryOnly)).toBe(false);
    expect(locationAllowed([{ country: "NG" }], countryOnly)).toBe(true);
  });
});

describe("cleaning what the browser sends", () => {
  it("keeps good entries, uppercases the country, and drops the rest", () => {
    expect(normalizeTargets([{ country: "ng" }, { country: "NIGERIA" }, { country: "K1" }, "NG", null, { city: "Lagos" }, { country: "KE", city: " Nairobi " }])).toEqual([{ country: "NG" }, { country: "KE", city: "Nairobi" }]);
  });

  it("removes duplicates and caps the list", () => {
    expect(normalizeTargets([{ country: "NG" }, { country: "ng" }])).toHaveLength(1);
    const many = Array.from({ length: 60 }, (_, i) => ({ country: "NG", city: `City ${i}` }));
    expect(normalizeTargets(many)).toHaveLength(MAX_TARGETS);
  });

  it("anything that is not a list means every location", () => {
    expect(normalizeTargets("NG")).toEqual([]);
    expect(normalizeTargets(undefined)).toEqual([]);
  });

  it("labels", () => {
    expect(targetLabel({ country: "NG", city: "Lagos" })).toBe("Lagos, NG");
    expect(targetLabel({ country: "NG" })).toBe("NG");
  });
});

describe("the ad server carries the targets through to the pool", () => {
  const snapshot = (targets: unknown): ServingSnapshot =>
    ({
      settings: { ads_enabled: true, default_slot_count: 10 },
      formats: [{ code: "F", media_types: ["image"], width: 320, height: 200, rotation_seconds: 5, slot_count: 10, no_consecutive_repeat: true, max_duration_seconds: null, max_file_bytes: 1, max_width: 1, max_height: 1, min_gap_seconds: 0, enabled: true }],
      placements: [{ code: "P", format_code: "F", page_scope: ["all_pages"], enabled: true, priority: 1 }],
      campaigns: [
        {
          id: "c1", placement_code: "P", status: "active", payment_verified: true, advertiser_status: "active", advertiser_name: "Shop",
          start_at: "2026-01-01T00:00:00Z", end_at: "2036-01-01T00:00:00Z", target_pages: [], target_locations: targets, slot_number: 1,
          creatives: [{ id: "cr1", format_code: "F", media_type: "image", media_url: "https://cdn.test/a.webp", thumbnail_url: null, destination_url: "https://shop.example.com/", headline: null, description: null, duration_seconds: null, width: 320, height: 200, file_size_bytes: 1, status: "active", validation_status: "valid", url_validation_status: "valid" }],
        },
      ],
    }) as unknown as ServingSnapshot;

  it("a targeted campaign's pool entry names its locations", () => {
    const [ad] = eligibleForPlacement(snapshot([{ country: "NG" }]), "P", Date.UTC(2026, 10, 6));
    expect(ad?.locs).toEqual([{ country: "NG" }]);
  });

  it("an untargeted one, or a snapshot from before 0325, ships none", () => {
    expect(eligibleForPlacement(snapshot([]), "P", Date.UTC(2026, 10, 6))[0]?.locs).toBeUndefined();
    expect(eligibleForPlacement(snapshot(undefined), "P", Date.UTC(2026, 10, 6))[0]?.locs).toBeUndefined();
  });

  it("the shared pool filters on it (teeth: removing the check fails this)", () => {
    const state = readFileSync("lib/ads-platform/serving-state.ts", "utf8");
    expect(state).toMatch(/locationAllowed\(ad\.locs, visitor\)/);
  });
});
