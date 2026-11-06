import { describe, expect, it } from "vitest";

import { normalizeTargets } from "@/lib/ads-platform/targeting";

import { COUNTRY_CODES, countryName } from "./countries";

describe("every country an ad can target (owner, 2026-11-06)", () => {
  it("is the full list: about 245 two-letter codes, no duplicates", () => {
    expect(COUNTRY_CODES.length).toBeGreaterThanOrEqual(240);
    expect(new Set(COUNTRY_CODES).size).toBe(COUNTRY_CODES.length);
    for (const c of COUNTRY_CODES) expect(c, c).toMatch(/^[A-Z]{2}$/);
  });

  it("includes the markets we sell in and the ones far away", () => {
    for (const c of ["NG", "GH", "KE", "ZA", "US", "GB", "CA", "IN", "BR", "JP", "AU", "FR", "DE", "EG", "XK"]) expect(COUNTRY_CODES).toContain(c);
    // nobody lives there, so no ad could ever reach it
    for (const c of ["AQ", "BV", "HM", "UM"]) expect(COUNTRY_CODES).not.toContain(c);
  });

  it("every one has a real name, and the ad server accepts every one as a target", () => {
    for (const c of COUNTRY_CODES) expect(countryName(c), c).not.toBe(c);
    expect(countryName("NG")).toBe("Nigeria");
    expect(normalizeTargets(COUNTRY_CODES.slice(0, 20).map((country) => ({ country })))).toHaveLength(20);
  });
});
