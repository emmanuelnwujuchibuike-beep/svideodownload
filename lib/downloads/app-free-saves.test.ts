import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/monetization/plan", () => ({ getUserPlan: async () => "free" }));
vi.mock("./app-limits", async () => await import("./app-limits-config"));

const { APP_FREE_SAVES, appDeviceHash, isAppClient, isPaidPlan, saveSubject, savesUsedUpMessage } = await import("./app-free-saves");

/** 0359: free app saves. The counting itself is proven in supabase/tests/0359_app_free_saves.pglite.mjs (mutants). */
describe("app saves: Pro, or 5 free per account and phone", () => {
  const req = (device?: string) => new Request("https://x.test/api/v1/app/media/file", { headers: device ? { "x-frenz-device": device } : {} });
  it("five free saves; Pro and Business are paid plans", () => {
    expect(APP_FREE_SAVES).toBe(5);
    expect(isPaidPlan("pro") && isPaidPlan("business") && !isPaidPlan("free")).toBe(true);
  });
  it("🔴 the device id is stored only as a keyed hash", () => {
    const id = "0123456789abcdef0123456789abcdef";
    const h = appDeviceHash(req(id), "secret-a");
    expect(h).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(h).not.toContain(id);
    expect(appDeviceHash(req(id), "secret-a")).toBe(h);
    expect(appDeviceHash(req(id), "secret-b")).not.toBe(h);
  });
  it("teeth: no header, a malformed one or no key gives no device", () => {
    expect(appDeviceHash(req(), "k")).toBeNull();
    expect(appDeviceHash(req("short"), "k")).toBeNull();
    expect(appDeviceHash(req("has spaces in it !!!!!!!!!!"), "k")).toBeNull();
    expect(appDeviceHash(req("0123456789abcdef0123456789abcdef"), null)).toBeNull();
  });
  it("the same link and format is the same save; another format is another", () => {
    expect(saveSubject("https://a.test/v", "f1", "video")).toBe(saveSubject("https://a.test/v", "f1", "video"));
    expect(saveSubject("https://a.test/v", "f2", "video")).not.toBe(saveSubject("https://a.test/v", "f1", "video"));
  });
  it("🔴 0365: a free member is held to the app's month (not the website's limit), Pro to its plan, before any byte", () => {
    const route = readFileSync("app/api/v1/app/media/file/route.ts", "utf8");
    const paid = route.indexOf("if (isPaidPlan(plan))");
    const quota = route.indexOf("if (!quota.allowed)");
    const free = route.indexOf("} else {", paid);
    const claim = route.indexOf("await claimAppSave(");
    const stream = route.indexOf("proxyToWorker(");
    expect(paid).toBeGreaterThan(0);
    expect(quota).toBeGreaterThan(paid);
    expect(free).toBeGreaterThan(quota);
    expect(claim).toBeGreaterThan(free);
    expect(stream).toBeGreaterThan(claim);
    expect(route).toMatch(/saveSubject\(data\.url, data\.formatId, data\.kind\), q\.get\("r"\)\)/);
    expect(route).toMatch(/fail\("upgrade_required", savesUsedUpMessage\(/);
    expect(route).toMatch(/fail\("reward_required", REWARD_REQUIRED_MESSAGE\)/);
  });
  it("the used-up message says when saves come back, and never where to buy on iPhone", () => {
    const at = "2027-01-01T00:00:00.000Z";
    expect(savesUsedUpMessage(5, at, "ios")).toBe("You've used this month's 5 free saves. They come back on 1 Jan.");
    expect(savesUsedUpMessage(5, at, "android")).toMatch(/Pro members/);
    expect(savesUsedUpMessage(1, at, "ios")).toMatch(/1 free save\./);
    // teeth: no upgrade wording on iPhone, even at 0
    expect(savesUsedUpMessage(0, at, "ios")).not.toMatch(/Pro|upgrade|buy/i);
  });
  it("402 upgrade_required and reward_required exist on both sides of the API", () => {
    expect(readFileSync("lib/api/respond.ts", "utf8")).toMatch(/upgrade_required: \{ status: 402/);
    expect(readFileSync("lib/sdk/types.ts", "utf8")).toMatch(/\| "upgrade_required"/);
    expect(readFileSync("lib/api/respond.ts", "utf8")).toMatch(/reward_required: \{ status: 402/);
    expect(readFileSync("lib/sdk/types.ts", "utf8")).toMatch(/\| "reward_required"/);
  });
  it("🔴 owner 2026-12-19: the app never saves signed out, and every app save (links, posts, wallpapers) is the app's month", () => {
    const wallpaper = readFileSync("app/api/wallpaper/route.ts", "utf8");
    expect(wallpaper).toMatch(/if \(app && !userId\)[\s\S]{0,300}status: 401/);
    expect(wallpaper).toMatch(/claimAppSave\(userId, appDeviceHash\(request\), saveSubject\(`wallpaper:/);
    const post = readFileSync("app/api/posts/[id]/download/route.ts", "utf8");
    expect(post).toMatch(/Sign in to download\." \}, \{ status: 401/);
    expect(post.indexOf('plan === "free" && isAppClient(request)')).toBeGreaterThan(0);
    expect(post.indexOf('plan === "free" && isAppClient(request)')).toBeLessThan(post.indexOf("consumeDaily(`postdl:"));
    for (const r of ["app/api/v1/app/media/file/route.ts", "app/api/v1/app/media/route.ts", "app/api/v1/app/reward/start/route.ts", "app/api/v1/app/reward/complete/route.ts"]) {
      expect(readFileSync(r, "utf8"), r).toMatch(/if \(!user\) return fail\("unauthorized"/);
    }
  });
  it("teeth: only the app's X-Client counts as the app", () => {
    const r = (c?: string) => new Request("https://x.test", { headers: c ? { "x-client": c } : {} });
    expect(isAppClient(r("ios")) && isAppClient(r("android"))).toBe(true);
    expect(isAppClient(r()) || isAppClient(r("web")) || isAppClient(r("ios2"))).toBe(false);
  });
});
