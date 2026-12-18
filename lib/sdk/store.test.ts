import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { stageOf } from "@/lib/store/outcome";

import { FrenzsaveClient, type StoreOrderStage } from "./index";

/* The app's store (0351) and bank-transfer (0357) calls: the website's routes, bodies its strict schemas accept, the
   Bearer token, and the routes really reading it. */

function harness(json: unknown) {
  const calls: { url: URL; method: string; body: unknown; auth: string | null }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: new URL(String(url)), method: init?.method ?? "(none)", body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: new Headers(init?.headers).get("authorization") });
    return new Response(JSON.stringify(json), { status: 200, headers: { "content-type": "application/json" } });
  });
  return { api: new FrenzsaveClient({ baseUrl: "https://frenz.test", getToken: () => "jwt", fetch: fetchImpl as unknown as typeof fetch, client: "ios" }), calls };
}

const buySchemaKeys = () => {
  const src = readFileSync("app/api/store/orders/route.ts", "utf8");
  const m = /const buySchema = z\s*\.object\(\{([\s\S]*?)\}\)\s*\.strict\(\)/.exec(src);
  if (!m?.[1]) throw new Error("buySchema not found");
  return [...m[1].matchAll(/^\s*(\w+):\s*z\./gm)].map((x) => x[1]);
};

describe("store", () => {
  it("buys with exactly the keys the route's strict schema takes", async () => {
    const { api, calls } = harness({ order: { id: "o1", stage: "processing" } });
    await api.buyStoreProduct({ productId: "p1", expectedCents: 1000, country: "NG", idempotencyKey: "store_0123456789abcdef" });
    const c = calls[0]!;
    expect([c.url.pathname, c.method, c.auth]).toEqual(["/api/store/orders", "POST", "Bearer jwt"]);
    expect(Object.keys(c.body as object).sort()).toEqual(buySchemaKeys().sort());
  });

  it("reads products, orders, one order and a code from their routes", async () => {
    const { api, calls } = harness({ products: [], orders: [], order: { id: "o1" }, code: "X" });
    await api.storeProducts();
    await api.storeOrders();
    await api.storeOrder("o1");
    await api.revealStoreCode("o1");
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual(["GET /api/store/products", "GET /api/store/orders", "GET /api/store/orders/o1", "POST /api/store/orders/o1/reveal"]);
  });

  it("knows every stage the server can answer", () => {
    const stages: StoreOrderStage[] = ["confirming_payment", "processing", "securing_code", "delivered", "returned", "needs_attention"];
    for (const s of ["reserved", "submitted", "processing", "uncertain", "delivered", "failed", "refunded", "anything"]) expect(stages).toContain(stageOf(s));
  });

  it("every store route and the bank-transfer route accept the app's Bearer token", () => {
    for (const f of ["app/api/store/products/route.ts", "app/api/store/orders/route.ts", "app/api/store/orders/[id]/route.ts", "app/api/store/orders/[id]/reveal/route.ts", "app/api/coin/bank-transfer/route.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toContain("getRequestSupabase(request)");
      expect(src, f).not.toContain("@/lib/supabase/server");
    }
  });

  it("the schema reader has teeth", () => {
    expect(buySchemaKeys()).toContain("expectedCents");
    expect(buySchemaKeys()).not.toContain("userId");
  });
});
