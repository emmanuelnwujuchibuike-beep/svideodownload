import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { deviceParam, GUEST_MAX_FILES, guestKeys, guestPass, memoryGuestStore, type GuestRequest } from "./guest-pass";

// owner, 2026-11-29: "after first download of the day, that device and IP must sign in to download, no reset for
// anonymous download" — and a guest had taken more than 20 Snapchat items.
const req = (over: Partial<GuestRequest> = {}): GuestRequest => ({ ip: "1.2.3.4", device: "dev-a", unit: "l:story", link: "story", file: "f0", ...over });

describe("a guest gets one link or batch a day, then signs in (server)", () => {
  it("the first unit passes, every file in it passes, and a second unit is refused", async () => {
    const s = memoryGuestStore();
    expect(await guestPass(s, req())).toBe("ok");
    for (let i = 1; i < GUEST_MAX_FILES; i++) expect(await guestPass(s, req({ file: `f${i}` })), `file ${i}`).toBe("ok");
    // a retry of a file already counted is not a new file
    expect(await guestPass(s, req({ file: "f3" }))).toBe("ok");
    // a second link the same day
    expect(await guestPass(s, req({ unit: "l:other", link: "other", file: "g0" }))).toBe("sign-in");
    // a batch the same day
    expect(await guestPass(s, req({ unit: "b:batch-2", link: "x", file: "x0" }))).toBe("sign-in");
  });

  it("🔴 more than 20 files in the one unit is refused (the >20 Snapchat items)", async () => {
    const s = memoryGuestStore();
    for (let i = 0; i < GUEST_MAX_FILES; i++) expect(await guestPass(s, req({ file: `f${i}` }))).toBe("ok");
    expect(await guestPass(s, req({ file: "f20" }))).toBe("sign-in");
    expect(GUEST_MAX_FILES).toBe(20);
  });

  it("🔴 no reset: a cleared browser (new device id, same phone) is still refused — and the same device id on a new network", async () => {
    const s = memoryGuestStore();
    const phone = { fingerprint: "fp-iphone-a" };
    expect(await guestPass(s, req(phone))).toBe("ok");
    expect(await guestPass(s, req({ ...phone, device: "dev-fresh", unit: "l:two", link: "two", file: "t0" }))).toBe("sign-in");
    expect(await guestPass(s, req({ ...phone, device: null, unit: "l:two", link: "two", file: "t0" }))).toBe("sign-in");
    expect(await guestPass(s, req({ ...phone, ip: "9.9.9.9", unit: "l:two", link: "two", file: "t0" }))).toBe("sign-in");
  });

  it("🔴 never the shared network (owner: \"I don't want the shared IP one\"): another phone on the same IP downloads", async () => {
    const s = memoryGuestStore();
    expect(await guestPass(s, req({ device: "dev-a", fingerprint: "fp-a" }))).toBe("ok");
    expect(await guestPass(s, req({ device: "dev-b", fingerprint: "fp-b", unit: "l:two", link: "two", file: "t0" }))).toBe("ok");
    // the IP is a key only when a request carries neither id
    expect(guestKeys({ ip: "1.2.3.4", device: "d", fingerprint: "f" }).some((k) => k.startsWith("ip:"))).toBe(false);
    expect(guestKeys({ ip: "1.2.3.4", device: null, fingerprint: null })).toEqual(["ip:1.2.3.4"]);
  });

  it("the link already taken today opens again (History re-fetching it), under another unit id", async () => {
    const s = memoryGuestStore();
    expect(await guestPass(s, req({ unit: "b:first", link: "story" }))).toBe("ok");
    expect(await guestPass(s, req({ unit: "t:history-row", link: "story", file: "f0" }))).toBe("ok");
  });

  it("a new day is a new download", async () => {
    const s = memoryGuestStore();
    expect(await guestPass(s, req(), "2026-11-29")).toBe("ok");
    expect(await guestPass(s, req({ unit: "l:two", link: "two" }), "2026-11-29")).toBe("sign-in");
    expect(await guestPass(s, req({ unit: "l:two", link: "two" }), "2026-11-30")).toBe("ok");
  });

  it("fails open with no store or a store that throws", async () => {
    expect(await guestPass(null, req())).toBe("ok");
    const broken = { claim: async () => { throw new Error("down"); }, add: async () => 0, has: async () => false, count: async () => 0 };
    expect(await guestPass(broken, req())).toBe("ok");
  });

  it("the device id is sanitised", () => {
    expect(deviceParam("abc-123")).toBe("abc-123");
    expect(deviceParam("a:b*c")).toBe("abc");
    expect(deviceParam(5)).toBeNull();
    expect(deviceParam("")).toBeNull();
  });

  it("wired: guests only, before any receipt; the route answers SIGN_IN_REQUIRED; the client opens the sign-in sheet", () => {
    const quota = readFileSync("lib/api/download-quota.ts", "utf8");
    expect(quota).toContain("if (!userId) {");
    expect(quota.indexOf("await guestPass(guestStore,")).toBeLessThan(quota.indexOf("await alreadyCounted(receipt"));
    const route = readFileSync("app/api/download/route.ts", "utf8");
    expect(route).toContain('code: "SIGN_IN_REQUIRED" }, { status: 401');
    expect(route).toContain("deviceParam(body.d), deviceParam(body.f)");
    expect(route).toContain('deviceParam(sp.get("d"))');
    expect(readFileSync("features/downloads/manager.ts", "utf8")).toMatch(/if \(\/\^Sign in to keep downloading\/\.test\(reason\)\) \{[\s\S]{0,600}?markGuestLocked\(\);\s*requestGuestSignIn\(\);/);
    expect(readFileSync("features/downloads/fetch-download.ts", "utf8")).toContain("target = await withDevice(target);");
    expect(readFileSync("features/downloads/worker-direct.ts", "utf8")).toContain('"t", "b", "d", "f", "rewardToken"');
  });
});
