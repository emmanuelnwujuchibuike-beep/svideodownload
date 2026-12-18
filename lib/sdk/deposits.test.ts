import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { FrenzsaveClient } from "./index";

/* Adding Frenz Coins from the app: the Bachs checkout the website already uses. The bodies must match the routes'
   strict schemas (an extra key is refused), and both routes must accept the app's Bearer token. */

function harness(json: unknown) {
  const calls: { url: URL; method: string; body: unknown; auth: string | null }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: new URL(String(url)), method: init?.method ?? "(none)", body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: new Headers(init?.headers).get("authorization") });
    return new Response(JSON.stringify(json), { status: 200, headers: { "content-type": "application/json" } });
  });
  return { api: new FrenzsaveClient({ baseUrl: "https://frenz.test", getToken: () => "jwt", fetch: fetchImpl as unknown as typeof fetch, client: "ios" }), calls };
}

const schemaKeys = (file: string) => {
  const src = readFileSync(file, "utf8");
  const m = /const schema = z\.object\(\{([\s\S]*?)\}\)\.strict\(\)/.exec(src);
  if (!m?.[1]) throw new Error(`no strict schema in ${file}`);
  return [...m[1].matchAll(/(\w+):\s*z\./g)].map((x) => x[1]);
};

describe("coin deposits (Bachs checkout)", () => {
  it("startCoinDeposit posts only keys the route's strict schema allows, with the Bearer token", async () => {
    const { api, calls } = harness({ ok: true, url: "https://checkout.bachs.test/x", reference: "fcd_1", amountCents: 500, holdHours: 1, reused: false });
    const out = await api.startCoinDeposit(500, "dep_0123456789abcdef");
    const call = calls[0]!;
    expect(call.url.pathname).toBe("/api/coin/deposits");
    expect(call.method).toBe("POST");
    expect(call.auth).toBe("Bearer jwt");
    const allowed = schemaKeys("app/api/coin/deposits/route.ts");
    expect(allowed).toContain("amountCents");
    for (const k of Object.keys(call.body as object)) expect(allowed).toContain(k);
    expect(out.url).toBe("https://checkout.bachs.test/x");
  });

  it("verifyCoinDeposit posts only the reference", async () => {
    const { api, calls } = harness({ status: "on_hold", amountCents: 500 });
    expect((await api.verifyCoinDeposit("fcd_1")).status).toBe("on_hold");
    expect(calls[0]!.url.pathname).toBe("/api/coin/deposits/verify");
    expect(Object.keys(calls[0]!.body as object)).toEqual(schemaKeys("app/api/coin/deposits/verify/route.ts"));
  });

  it("both routes accept the app's Bearer token (not the cookie-only client)", () => {
    for (const f of ["app/api/coin/deposits/route.ts", "app/api/coin/deposits/verify/route.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toContain("getRequestSupabase(request)");
      expect(src, f).not.toContain("@/lib/supabase/server");
    }
  });

  it("the wallet's deposit rules are read from the field the server sends", async () => {
    expect(readFileSync("lib/coin/wallet.ts", "utf8")).toMatch(/deposits: \{ enabled: boolean; holdHours: number; minCents: number; maxCents: number \}/);
    const { api } = harness({ enabled: true, deposits: { enabled: true, holdHours: 2, minCents: 100, maxCents: 500000 } });
    expect((await api.coinWallet()).deposits).toEqual({ enabled: true, holdHours: 2, minCents: 100, maxCents: 500000 });
    const off = harness({ enabled: true });
    expect((await off.api.coinWallet()).deposits.enabled).toBe(false);
  });

  it("the schema reader has teeth: a body key the route doesn't allow is caught", () => {
    expect(schemaKeys("app/api/coin/deposits/route.ts")).not.toContain("userId");
  });
});
