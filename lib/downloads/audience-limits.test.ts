import { describe, expect, it } from "vitest";

import { DEFAULT_AUDIENCE_LIMITS, effectiveLimits, readAudienceLimits, validateAudienceLimits, type AudienceLimits } from "./audience-limits";
import { guestPass, memoryGuestStore } from "./guest-pass";

/* Owner 2026-12-01: download and batch limits for anonymous and signed-in visitors separately, and per country. */

const base = { downloads: 150, batches: 2, sources: 3 };
const cfg: AudienceLimits = {
  anonymousDownloads: 2,
  anonymousBatches: 1,
  anonymousSources: 2,
  anonymousWeeklyDownloads: 10,
  signedInWeeklyDownloads: 500,
  newAccountDays: 7,
  newAccountDownloads: null,
  newAccountWeeklyDownloads: null,
  regions: [
    { country: "NG", anonymousDownloads: 5, signedInDownloads: 300, anonymousBatches: null, signedInBatches: 4, anonymousSources: null, signedInSources: 6, anonymousWeeklyDownloads: 20, signedInWeeklyDownloads: null, newAccountDownloads: 1, newAccountWeeklyDownloads: null },
    { country: "IN", anonymousDownloads: 0, signedInDownloads: null, anonymousBatches: 0, signedInBatches: null, anonymousSources: null, signedInSources: null, anonymousWeeklyDownloads: null, signedInWeeklyDownloads: 0, newAccountDownloads: null, newAccountWeeklyDownloads: null },
  ],
};

describe("the rule: audience first, then the country override", () => {
  it("until the admin saves, everything is today's behaviour (anonymous 1 download, batches as signed-in)", () => {
    expect(effectiveLimits({ signedIn: false, country: "" }, base)).toEqual({ downloads: 1, batches: 2, sources: 3, weeklyDownloads: null });
    expect(effectiveLimits({ signedIn: true, country: "US" }, base)).toEqual({ downloads: 150, batches: 2, sources: 3, weeklyDownloads: null });
  });
  it("anonymous and signed-in get their own numbers", () => {
    expect(effectiveLimits({ signedIn: false, country: "US" }, base, cfg)).toEqual({ downloads: 2, batches: 1, sources: 2, weeklyDownloads: 10 });
    expect(effectiveLimits({ signedIn: true, country: "US" }, base, cfg)).toEqual({ downloads: 150, batches: 2, sources: 3, weeklyDownloads: 500 });
  });
  it("a listed country uses its own numbers; an empty box falls back to the audience's number", () => {
    expect(effectiveLimits({ signedIn: false, country: "NG" }, base, cfg)).toEqual({ downloads: 5, batches: 1, sources: 2, weeklyDownloads: 20 });
    expect(effectiveLimits({ signedIn: true, country: "ng" }, base, cfg)).toEqual({ downloads: 300, batches: 4, sources: 6, weeklyDownloads: 500 });
    expect(effectiveLimits({ signedIn: false, country: "IN" }, base, cfg)).toEqual({ downloads: 0, batches: 0, sources: 2, weeklyDownloads: 10 });
    expect(effectiveLimits({ signedIn: true, country: "IN" }, base, cfg)).toEqual({ downloads: 150, batches: 2, sources: 3, weeklyDownloads: 0 });
  });
  it("an unknown country never matches a region", () => {
    expect(effectiveLimits({ signedIn: false, country: "" }, base, cfg)).toEqual({ downloads: 2, batches: 1, sources: 2, weeklyDownloads: 10 });
    expect(effectiveLimits({ signedIn: false, country: "XX1" }, base, cfg).downloads).toBe(2);
  });
});

describe("validation refuses, never rounds", () => {
  it("accepts a valid record", () => {
    expect(validateAudienceLimits(cfg)).toEqual({ ok: true, value: cfg });
  });
  it("refuses fractions, negatives, bad or repeated countries, too many sources", () => {
    expect(validateAudienceLimits({ ...cfg, anonymousDownloads: 1.5 }).ok).toBe(false);
    expect(validateAudienceLimits({ ...cfg, anonymousDownloads: -1 }).ok).toBe(false);
    expect(validateAudienceLimits({ ...cfg, anonymousSources: 65 }).ok).toBe(false);
    expect(validateAudienceLimits({ ...cfg, signedInWeeklyDownloads: 2.5 }).ok).toBe(false);
    expect(validateAudienceLimits({ ...cfg, regions: [{ ...cfg.regions[0]!, anonymousWeeklyDownloads: -3 }] }).ok).toBe(false);
    expect(validateAudienceLimits({ ...cfg, regions: [{ ...cfg.regions[0]!, country: "Nigeria" }] }).ok).toBe(false);
    expect(validateAudienceLimits({ ...cfg, regions: [cfg.regions[0]!, cfg.regions[0]!] }).ok).toBe(false);
    expect(validateAudienceLimits({ ...cfg, regions: [{ ...cfg.regions[0]!, signedInDownloads: 2.5 }] }).ok).toBe(false);
  });
  it("a broken stored record reads as the defaults (never a half-applied one)", () => {
    expect(readAudienceLimits({ anonymousDownloads: "lots" })).toEqual(DEFAULT_AUDIENCE_LIMITS);
    expect(readAudienceLimits(null)).toEqual(DEFAULT_AUDIENCE_LIMITS);
    expect(readAudienceLimits({ anonymousDownloads: 4 })).toEqual({ ...DEFAULT_AUDIENCE_LIMITS, anonymousDownloads: 4 });
  });
});

describe("the guest allowance (anonymous downloads per day)", () => {
  const req = (unit: string, allowance?: number) => ({ ip: "1.2.3.4", device: "dev1", fingerprint: "fp1", unit, link: unit, file: `${unit}|f`, allowance });
  it("default 1: the first link passes, a second asks to sign in, the first may be fetched again", async () => {
    const s = memoryGuestStore();
    expect(await guestPass(s, req("a"), "2026-12-01")).toBe("ok");
    expect(await guestPass(s, req("b"), "2026-12-01")).toBe("sign-in");
    expect(await guestPass(s, req("a"), "2026-12-01")).toBe("ok");
  });
  it("the admin's number: 3 links pass, the 4th asks to sign in; a refused link never sneaks through later", async () => {
    const s = memoryGuestStore();
    for (const u of ["a", "b", "c"]) expect(await guestPass(s, req(u, 3), "2026-12-01")).toBe("ok");
    expect(await guestPass(s, req("d", 3), "2026-12-01")).toBe("sign-in");
    expect(await guestPass(s, req("d", 3), "2026-12-01")).toBe("sign-in");
    expect(await guestPass(s, req("b", 3), "2026-12-01")).toBe("ok");
  });
  it("0 = sign in before the first download", async () => {
    expect(await guestPass(memoryGuestStore(), req("a", 0), "2026-12-01")).toBe("sign-in");
  });
});

describe("the weekly cap (owner 2026-12-01: free users, per audience and per country)", () => {
  it("a week is Monday to Sunday, UTC", async () => {
    const { utcWeekOf } = await import("@/lib/rate-limit");
    expect(utcWeekOf(new Date("2026-12-01T10:00:00Z"))).toBe("2026-11-30"); // Tuesday → that Monday
    expect(utcWeekOf(new Date("2026-11-30T00:00:00Z"))).toBe("2026-11-30"); // Monday itself
    expect(utcWeekOf(new Date("2026-12-06T23:59:59Z"))).toBe("2026-11-30"); // Sunday night
    expect(utcWeekOf(new Date("2026-12-07T00:00:00Z"))).toBe("2026-12-07"); // next Monday
  });
  it("the quota checks the week BEFORE charging the day, counts it only after the day accepted, and says week", async () => {
    const { readFileSync } = await import("node:fs");
    const q = readFileSync("lib/api/download-quota.ts", "utf8");
    const peek = q.indexOf("(await peekWeekly(key)) >= weekly");
    const day = q.indexOf("const r = await consumeDaily(key, limit, receipt);");
    // owner 12-01: counted only once the day accepted it (inside "if (r.allowed)", with the phone's counts)
    const count = q.indexOf("    if (weekly !== null) await countWeekly(key);", q.indexOf("if (r.allowed) {"));
    expect(peek).toBeGreaterThan(-1);
    expect(day).toBeGreaterThan(peek);
    expect(count).toBeGreaterThan(day);
    expect(q).toContain('period: "week"');
    const route = readFileSync("app/api/download/route.ts", "utf8");
    expect(route).toContain("Weekly limit reached on this device. Upgrade to Pro to continue.");
    const sheet = readFileSync("features/monetization/upgrade-pro-sheet.tsx", "utf8");
    expect(sheet).toContain("Weekly limit for free accounts reached");
    expect(readFileSync("features/downloads/floating-progress.tsx", "utf8")).toContain("Weekly limit for free accounts reached");
    expect(readFileSync("features/downloads/download-player.tsx", "utf8")).toContain("Weekly limit for free accounts reached");
  });
});

describe("🔴 clearing the browser never gives an anonymous visitor another free download (owner 2026-12-01)", () => {
  const day = "2026-12-01";
  it("same phone, browser cleared (NEW device id, same fingerprint) → sign in", async () => {
    const s = memoryGuestStore();
    expect(await guestPass(s, { ip: "9.9.9.9", device: "old-id", fingerprint: "phone-A", unit: "l:1", link: "l1", file: "l1|f" }, day)).toBe("ok");
    expect(await guestPass(s, { ip: "9.9.9.9", device: "new-id", fingerprint: "phone-A", unit: "l:2", link: "l2", file: "l2|f" }, day)).toBe("sign-in");
  });
  it("fingerprint stripped and a forged new device id → still sign in (the network key holds)", async () => {
    const s = memoryGuestStore();
    expect(await guestPass(s, { ip: "9.9.9.9", device: "id-1", fingerprint: null, unit: "l:1", link: "l1", file: "l1|f" }, day)).toBe("ok");
    expect(await guestPass(s, { ip: "9.9.9.9", device: "id-2", fingerprint: null, unit: "l:2", link: "l2", file: "l2|f" }, day)).toBe("sign-in");
    expect(await guestPass(s, { ip: "9.9.9.9", device: null, fingerprint: null, unit: "l:3", link: "l3", file: "l3|f" }, day)).toBe("sign-in");
  });
  it("a DIFFERENT phone on the same shared network (its own fingerprint) is not locked", async () => {
    const s = memoryGuestStore();
    expect(await guestPass(s, { ip: "9.9.9.9", device: "a", fingerprint: "phone-A", unit: "l:1", link: "l1", file: "l1|f" }, day)).toBe("ok");
    expect(await guestPass(s, { ip: "9.9.9.9", device: "b", fingerprint: "phone-B", unit: "l:2", link: "l2", file: "l2|f" }, day)).toBe("ok");
  });
});

describe("new accounts (owner 2026-12-01: under 7 days, their own daily and weekly limits)", () => {
  const withNew = { ...cfg, newAccountDays: 7, newAccountDownloads: 3, newAccountWeeklyDownloads: 10 };
  it("an account younger than the age gets the new-account numbers, in any country", () => {
    expect(effectiveLimits({ signedIn: true, country: "US", accountAgeDays: 2 }, base, withNew)).toMatchObject({ downloads: 3, weeklyDownloads: 10 });
    // Nigeria has its own new-account number (1) in the fixture
    expect(effectiveLimits({ signedIn: true, country: "NG", accountAgeDays: 6.9 }, base, withNew)).toMatchObject({ downloads: 1, weeklyDownloads: 10 });
  });
  it("from the age on, the normal signed-in numbers", () => {
    expect(effectiveLimits({ signedIn: true, country: "US", accountAgeDays: 7 }, base, withNew)).toMatchObject({ downloads: 150, weeklyDownloads: 500 });
  });
  it("an empty box keeps the signed-in number; an unknown age is an established account", () => {
    const dayOnly = { ...cfg, newAccountDownloads: 3, newAccountWeeklyDownloads: null };
    expect(effectiveLimits({ signedIn: true, country: "US", accountAgeDays: 1 }, base, dayOnly)).toMatchObject({ downloads: 3, weeklyDownloads: 500 });
    expect(effectiveLimits({ signedIn: true, country: "US", accountAgeDays: null }, base, withNew)).toMatchObject({ downloads: 150 });
  });
  it("guests are never 'new accounts'", () => {
    expect(effectiveLimits({ signedIn: false, country: "US", accountAgeDays: 1 }, base, withNew).downloads).toBe(2);
  });
  it("validation: the age is 1 to 365 whole days", () => {
    expect(validateAudienceLimits({ ...withNew, newAccountDays: 0 }).ok).toBe(false);
    expect(validateAudienceLimits({ ...withNew, newAccountDays: 2.5 }).ok).toBe(false);
    expect(validateAudienceLimits(withNew).ok).toBe(true);
  });
  it("🔴 the age comes from the ACCOUNT on the server (auth creation time) — nothing on the device can reset it", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("lib/downloads/audience-limits-server.ts", "utf8");
    expect(src).toContain("auth.admin.getUserById(userId)");
    expect(readFileSync("lib/api/download-quota.ts", "utf8")).toContain("freeLimitsFor({ signedIn: !!userId, country, userId, device: { id: device ?? null, fingerprint: fingerprint ?? null } })");
  });
});

describe("new accounts per country (owner 2026-12-01: one default, a country's own numbers on top)", () => {
  const withNew = { ...cfg, newAccountDays: 7, newAccountDownloads: 3, newAccountWeeklyDownloads: 10 };
  it("a listed country's new-account number wins; an empty box uses the default new-account number", () => {
    expect(effectiveLimits({ signedIn: true, country: "NG", accountAgeDays: 1 }, base, withNew)).toMatchObject({ downloads: 1, weeklyDownloads: 10 });
    expect(effectiveLimits({ signedIn: true, country: "IN", accountAgeDays: 1 }, base, withNew)).toMatchObject({ downloads: 3, weeklyDownloads: 10 });
    expect(effectiveLimits({ signedIn: true, country: "US", accountAgeDays: 1 }, base, withNew)).toMatchObject({ downloads: 3, weeklyDownloads: 10 });
  });
});
