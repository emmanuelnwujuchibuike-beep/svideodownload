import { describe, expect, it } from "vitest";

import { admobUnitFor, DEFAULT_APP_LIMITS, isAdmobUnit, monthKey, nextMonthStart, sanitizeAppLimits } from "./app-limits-config";

describe("the app's own save limits (0365)", () => {
  it("defaults: 5 a month with a reward ad, AdMob off until the admin adds units", () => {
    expect(sanitizeAppLimits(undefined)).toEqual(DEFAULT_APP_LIMITS);
    expect(DEFAULT_APP_LIMITS).toMatchObject({ freeMonthlySaves: 5, rewardAdRequired: true, admobIosRewardedUnit: "", campaignFallback: true });
  });
  it("🔴 numbers are clamped; a missing or broken number never means unlimited", () => {
    expect(sanitizeAppLimits({ freeMonthlySaves: -3 }).freeMonthlySaves).toBe(0);
    expect(sanitizeAppLimits({ freeMonthlySaves: 1e9 }).freeMonthlySaves).toBe(10_000);
    expect(sanitizeAppLimits({ freeMonthlySaves: "abc" }).freeMonthlySaves).toBe(5);
    expect(sanitizeAppLimits({ freeMonthlySaves: "12" }).freeMonthlySaves).toBe(12);
    expect(sanitizeAppLimits({ freeMonthlySaves: 0 }).freeMonthlySaves).toBe(0);
    expect(sanitizeAppLimits({ campaignMinSeconds: 1 }).campaignMinSeconds).toBe(5);
    expect(sanitizeAppLimits({ campaignMinSeconds: 600 }).campaignMinSeconds).toBe(60);
  });
  it("🔴 a malformed AdMob unit becomes off, never a broken ad request", () => {
    const good = "ca-app-pub-3940256099942544/1712485313";
    expect(isAdmobUnit(good)).toBe(true);
    expect(sanitizeAppLimits({ admobIosRewardedUnit: ` ${good} ` }).admobIosRewardedUnit).toBe(good);
    expect(sanitizeAppLimits({ admobIosRewardedUnit: "ca-app-pub-123~456" }).admobIosRewardedUnit).toBe("");
    expect(sanitizeAppLimits({ admobAndroidRewardedUnit: "<script>" }).admobAndroidRewardedUnit).toBe("");
  });
  it("the unit follows the app's platform", () => {
    const s = sanitizeAppLimits({ admobIosRewardedUnit: "ca-app-pub-1111111111111111/2222222222", admobAndroidRewardedUnit: "" });
    expect(admobUnitFor(s, "ios")).toBe("ca-app-pub-1111111111111111/2222222222");
    expect(admobUnitFor(s, "android")).toBeNull();
    expect(admobUnitFor(s, null)).toBeNull();
  });
  it("the month is UTC, and saves come back on the 1st (also across a year)", () => {
    expect(monthKey(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12");
    expect(monthKey(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
    expect(nextMonthStart(new Date("2026-12-19T12:00:00Z")).toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(nextMonthStart(new Date("2027-01-31T12:00:00Z")).toISOString()).toBe("2027-02-01T00:00:00.000Z");
  });
});
