import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { HANDOFF_TTL_SECONDS, handoffTarget, mintHandoff, redeemHandoff, type HandoffStore } from "@/lib/auth/web-handoff";

function memoryStore(): HandoffStore & { ttl: number[]; keys: () => string[] } {
  const m = new Map<string, string>();
  const ttl: number[] = [];
  return {
    ttl,
    keys: () => [...m.keys()],
    set: async (k, v, t) => void (m.set(k, v), ttl.push(t)),
    getdel: async (k) => {
      const v = m.get(k) ?? null;
      m.delete(k);
      return v;
    },
  };
}

describe("which pages the app may open signed in", () => {
  it.each(["/wallet/deposit", "/wallet/deposit?amount=25", "/advertise/campaigns", "/advertise/create", "/ai/usage", "/ai/lip-sync", "/u/gina_x?tab=sub", "/gina?tab=sub"])("Android may open %s", (p) => {
    expect(handoffTarget(p, "android")?.path).toBe(p);
  });

  it("the iPhone app is never handed a page where money is spent (App Store 3.1.1)", () => {
    for (const p of ["/wallet/deposit", "/advertise/campaigns", "/ai/usage", "/u/gina?tab=sub"]) expect(handoffTarget(p, "ios"), p).toBeNull();
  });

  it.each(["https://evil.example/wallet/deposit", "//evil.example/x", "/admin", "/wallet/withdraw", "/wallet/deposit?amount=1&next=//evil", "/settings", "", null, 42, "/wallet/deposit\n"])("refuses %j", (p) => {
    expect(handoffTarget(p, "android")).toBeNull();
  });
});

describe("the one-time token", () => {
  it("works once, for the member and page it was made for", async () => {
    const store = memoryStore();
    const token = (await mintHandoff("user-1", "/wallet/deposit", store))!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(store.ttl).toEqual([HANDOFF_TTL_SECONDS]);
    expect(HANDOFF_TTL_SECONDS).toBeLessThanOrEqual(300);
    // only a hash is stored, never the token itself
    expect(store.keys().join()).not.toContain(token);
    expect(await redeemHandoff(token, store)).toEqual({ userId: "user-1", path: "/wallet/deposit" });
    expect(await redeemHandoff(token, store)).toBeNull();
  });

  it("a made-up or malformed token opens nothing", async () => {
    const store = memoryStore();
    await mintHandoff("user-1", "/ai/usage", store);
    expect(await redeemHandoff("A".repeat(43), store)).toBeNull();
    expect(await redeemHandoff("short", store)).toBeNull();
    expect(await redeemHandoff(undefined, store)).toBeNull();
  });

  it("a stored value pointing off-site is never followed", async () => {
    const store: HandoffStore = { set: async () => undefined, getdel: async () => JSON.stringify({ u: "user-1", p: "//evil.example" }) };
    expect(await redeemHandoff("B".repeat(43), store)).toBeNull();
  });

  it("fails closed with no store", async () => {
    expect(await mintHandoff("user-1", "/ai/usage", null)).toBeNull();
    expect(await redeemHandoff("C".repeat(43), null)).toBeNull();
  });
});

describe("the routes", () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
  it("minting needs a signed-in member and the page list, with the app's platform", () => {
    const src = read("app/api/v1/app/web-handoff/route.ts");
    expect(src).toMatch(/if \(!user\) return fail\("unauthorized"/);
    expect(src).toMatch(/handoffTarget\(body\.path, appClientOf\(request\)\)/);
  });
  it("the website route redeems once, keeps two-step sign-in, and never caches the link", () => {
    const src = read("app/auth/handoff/route.ts");
    expect(src).toMatch(/redeemHandoff\(/);
    expect(src).toMatch(/needsMfaStepUp\(supabase\)/);
    expect(src).toMatch(/"Cache-Control", "no-store"/);
    expect(src).toMatch(/"Referrer-Policy", "no-referrer"/);
  });
});
