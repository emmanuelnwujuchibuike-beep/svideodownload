import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/monetization/plan", () => ({ getUserPlan: async () => "free" }));

const { APP_FREE_SAVES, appDeviceHash, isPaidPlan, saveSubject } = await import("./app-free-saves");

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
  it("🔴 the save route takes a free save only after the daily limit said yes, and before any byte is sent", () => {
    const route = readFileSync("app/api/v1/app/media/file/route.ts", "utf8");
    const quota = route.indexOf("if (!quota.allowed)");
    const claim = route.indexOf("await claimAppSave(");
    const stream = route.indexOf("proxyToWorker(");
    expect(quota).toBeGreaterThan(0);
    expect(claim).toBeGreaterThan(quota);
    expect(stream).toBeGreaterThan(claim);
    expect(route).toMatch(/fail\("upgrade_required", FREE_SAVES_USED_UP\)/);
  });
  it("402 upgrade_required exists on both sides of the API", () => {
    expect(readFileSync("lib/api/respond.ts", "utf8")).toMatch(/upgrade_required: \{ status: 402/);
    expect(readFileSync("lib/sdk/types.ts", "utf8")).toMatch(/\| "upgrade_required"/);
  });
});
