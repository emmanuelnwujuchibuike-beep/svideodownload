import { createHmac, randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { openCode, sealCode } from "./code-vault";
import { aphroGiftConfig, dtOneConfig, storeCodeKey, supplierConfigured } from "./config";
import { autoPriceCents, decimalToMinor, minorToUsdCents } from "./money";
import { backoffMs, decide, stageOf } from "./outcome";
import { aphroGift, verifyAphroSignature } from "./suppliers/aphrogift";
import { dtOne } from "./suppliers/dtone";
import type { SupplierOrderRef } from "./suppliers/types";

/**
 * The digital code store (0351) without a network or a database: the code vault, exact money, the failure table, and
 * both supplier adapters against scripted answers in the shapes their published docs show. The money functions are
 * proven against real PostgreSQL in supabase/tests/0351_digital_store.pglite.mjs (with mutants).
 */

const KEY = randomBytes(32);
const ORDER = "6f1c2b3a-1111-4111-8111-111111111111";

describe("the code vault (AES-256-GCM, bound to its order)", () => {
  it("seals and opens a code with its PIN and serial", () => {
    const sealed = sealCode({ code: "GIFT-1234-ABCD", pin: "9876", serial: "S1" }, ORDER, KEY);
    expect(sealed).toMatch(/^v1\./);
    expect(sealed).not.toContain("GIFT-1234");
    expect(openCode(sealed, ORDER, KEY)).toEqual({ code: "GIFT-1234-ABCD", pin: "9876", serial: "S1" });
  });
  it("teeth: another order, another key or a tampered byte cannot open it", () => {
    const sealed = sealCode({ code: "GIFT-1234-ABCD" }, ORDER, KEY);
    expect(() => openCode(sealed, "6f1c2b3a-2222-4222-8222-222222222222", KEY)).toThrow();
    expect(() => openCode(sealed, ORDER, randomBytes(32))).toThrow();
    const parts = sealed.split(".");
    const body = Buffer.from(parts[3]!, "base64url");
    body[0] = body[0]! ^ 1;
    expect(() => openCode([parts[0], parts[1], parts[2], body.toString("base64url")].join("."), ORDER, KEY)).toThrow();
  });
  it("two seals of the same code differ (a fresh IV each time)", () => {
    expect(sealCode({ code: "X" }, ORDER, KEY)).not.toBe(sealCode({ code: "X" }, ORDER, KEY));
  });
  it("the key is exactly 32 bytes of base64, or none", () => {
    expect(storeCodeKey({ STORE_CODE_KEY: KEY.toString("base64") })?.length).toBe(32);
    expect(storeCodeKey({ STORE_CODE_KEY: randomBytes(16).toString("base64") })).toBeNull();
    expect(storeCodeKey({})).toBeNull();
  });
});

describe("money is exact", () => {
  it("parses decimals by their text, never a float multiply", () => {
    expect(decimalToMinor("10.11")).toBe(1011);
    expect(decimalToMinor(10.11)).toBe(1011);
    expect(decimalToMinor("0.1")).toBe(10);
    expect(decimalToMinor("58700.00")).toBe(5_870_000);
    expect(decimalToMinor("19.990")).toBe(1999);
  });
  it("teeth: more places than the currency has, negatives or junk are refused (never rounded)", () => {
    expect(decimalToMinor("10.115")).toBeNull();
    expect(decimalToMinor("-1")).toBeNull();
    expect(decimalToMinor("1e3")).toBeNull();
    expect(decimalToMinor(null)).toBeNull();
  });
  it("a supplier cost in naira becomes US cents at the rate, rounded UP (never understated)", () => {
    expect(minorToUsdCents(1_400_000, "NGN", 1400)).toBe(1000);
    expect(minorToUsdCents(1_400_001, "NGN", 1400)).toBe(1001);
    expect(minorToUsdCents(999, "USD", null)).toBe(999);
    expect(minorToUsdCents(1, "NGN", null)).toBeNull();
  });
});

describe("the automatic price (0352: the store runs by itself)", () => {
  it("is the wholesale cost in US cents plus the margin, rounded UP", () => {
    expect(autoPriceCents(1000, "USD", null, 1000)).toBe(1100);
    expect(autoPriceCents(1011, "USD", null, 1000)).toBe(1113); // 1112.1 → 1113, never under
    expect(autoPriceCents(1_400_000, "NGN", 1400, 1000)).toBe(1100);
    expect(autoPriceCents(1000, "USD", null, 0)).toBe(1000);
  });
  it("0353: the owner earns a flat $1 on every sale, on top of the cost (and any margin)", () => {
    expect(autoPriceCents(1000, "USD", null, 0, 100)).toBe(1100);
    expect(autoPriceCents(1_400_000, "NGN", 1400, 0, 100)).toBe(1100);
    expect(autoPriceCents(1011, "USD", null, 1000, 100)).toBe(1213);
    expect(autoPriceCents(1000, "USD", null, 0, -50)).toBe(1000); // never below cost
    expect(autoPriceCents(null, "USD", null, 0, 100)).toBeNull(); // no cost, no price — the $1 is never sold alone
  });
  it("teeth: no cost, no rate for a naira cost, or a silly margin is never priced by a guess", () => {
    expect(autoPriceCents(null, "USD", null, 1000)).toBeNull();
    expect(autoPriceCents(0, "USD", null, 1000)).toBeNull();
    expect(autoPriceCents(1_400_000, "NGN", null, 1000)).toBeNull();
    expect(autoPriceCents(1000, null, null, 1000)).toBeNull();
    expect(autoPriceCents(1000, "USD", null, 99_999)).toBe(2000); // clamped to 100 %
    expect(autoPriceCents(1000, "USD", null, -500)).toBe(1000); // never below cost
  });
});

describe("the failure table (owner spec Phase 8)", () => {
  const ctx = { attempts: 0, ageMs: 1000, reviewAfterMs: 6 * 3600_000 };
  it("delivered → settle; definite failure → release; no balance → release AND pause the supplier", () => {
    expect(decide({ kind: "delivered", code: { code: "x" }, supplierOrderId: "o", supplierItemId: null, status: "delivered", cost: null }, ctx)).toEqual({ act: "settle" });
    expect(decide({ kind: "failed", reason: "r", insufficientBalance: false, supplierOrderId: null, status: null }, ctx)).toMatchObject({ act: "release", pauseSupplier: false });
    expect(decide({ kind: "failed", reason: "r", insufficientBalance: true, supplierOrderId: null, status: null }, ctx)).toMatchObject({ act: "release", pauseSupplier: true });
  });
  it("🔴 pending and uncertain KEEP the reservation and check again — never release, never re-buy", () => {
    expect(decide({ kind: "pending", supplierOrderId: "o", supplierItemId: null, status: "sourcing", cost: null }, ctx)).toMatchObject({ act: "wait", status: "processing" });
    expect(decide({ kind: "uncertain", reason: "timeout" }, ctx)).toMatchObject({ act: "wait", status: "uncertain" });
  });
  it("unresolved for too long goes to a person, coins still reserved", () => {
    expect(decide({ kind: "uncertain", reason: "timeout" }, { ...ctx, ageMs: 7 * 3600_000 })).toMatchObject({ act: "review" });
  });
  it("checks back off, and stages map to the four steps", () => {
    expect(backoffMs(0)).toBeLessThan(backoffMs(5));
    expect(backoffMs(999)).toBe(600_000);
    expect(["reserved", "submitted", "processing", "uncertain", "delivered", "failed", "review"].map(stageOf)).toEqual(["confirming_payment", "processing", "securing_code", "securing_code", "delivered", "returned", "needs_attention"]);
  });
});

/* ─────────────────────────── scripted suppliers ─────────────────────────── */

type Call = { url: string; method: string; body: unknown; headers: Record<string, string> };
function script(routes: ((c: Call) => Response | null | Promise<Response | null>)[]) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    const c: Call = { url, method: String(init.method), body: init.body ? JSON.parse(String(init.body)) : null, headers: init.headers as Record<string, string> };
    calls.push(c);
    for (const r of routes) {
      const out = await r(c);
      if (out) return out;
    }
    throw new Error(`unscripted ${c.method} ${url}`);
  }) as unknown as typeof fetch;
  return { f, calls };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const REF: SupplierOrderRef = { reference: "frzord_0123456789abcdef0123456789abcdef", supplierProductId: "prd_1", supplierOrderId: null, supplierItemId: null };

describe("Aphro Gift adapter (aphrogift.com/developers.html)", () => {
  const cfg = { ...aphroGiftConfig({ APHROGIFT_API_KEY: "ak_live_0123456789abcdef" }) };
  const order = (status: string) => ({ order: { id: "ord_1", paymentStatus: "paid", currency: "NGN", totalMinor: 1_400_000, items: [{ id: "itm_1", name: "Card", fulfillmentStatus: status }] }, replayed: false });

  it("buys under OUR reference as the idempotency key, and is delivered only once the code is revealed", async () => {
    const s = script([(c) => (c.url.endsWith("/orders") && c.method === "POST" ? json(201, order("delivered")) : null), (c) => (c.url.endsWith("/orders/ord_1/items/itm_1/reveal") ? json(200, { itemId: "itm_1", delivery: { codes: [{ code: "GIFT-1", pin: "77" }] } }) : null)]);
    const out = await aphroGift({ cfg, fetch: s.f }).submit(REF);
    expect(s.calls[0]!.body).toEqual({ idempotencyKey: REF.reference, items: [{ productId: "prd_1", quantity: 1 }] });
    expect(s.calls[0]!.headers.Authorization).toBe("Bearer ak_live_0123456789abcdef");
    expect(out).toMatchObject({ kind: "delivered", code: { code: "GIFT-1", pin: "77" }, supplierOrderId: "ord_1", supplierItemId: "itm_1", cost: { minor: 1_400_000, currency: "NGN" } });
  });
  it("sourcing = pending (never delivered without a code)", async () => {
    const s = script([(c) => (c.method === "POST" ? json(201, order("sourcing")) : null)]);
    expect(await aphroGift({ cfg, fetch: s.f }).submit(REF)).toMatchObject({ kind: "pending", supplierOrderId: "ord_1" });
  });
  it("delivered but the reveal says not_delivered (404) is still pending", async () => {
    const s = script([(c) => (c.url.endsWith("/orders") ? json(201, order("delivered")) : null), () => json(404, { error: "not_delivered" })]);
    expect(await aphroGift({ cfg, fetch: s.f }).submit(REF)).toMatchObject({ kind: "pending" });
  });
  it("402 insufficient_balance is a definite failure that pauses the supplier", async () => {
    const s = script([() => json(402, { error: { code: "insufficient_balance" } })]);
    expect(await aphroGift({ cfg, fetch: s.f }).submit(REF)).toMatchObject({ kind: "failed", insufficientBalance: true });
  });
  it("🔴 a 5xx, a timeout or an unreadable answer is UNCERTAIN, never a failure", async () => {
    expect(await aphroGift({ cfg, fetch: script([() => json(503, {})]).f }).submit(REF)).toMatchObject({ kind: "uncertain" });
    expect(await aphroGift({ cfg, fetch: (async () => { throw new DOMException("timeout", "TimeoutError"); }) as unknown as typeof fetch }).submit(REF)).toMatchObject({ kind: "uncertain" });
  });
  it("🔴 checking an order whose create answer was lost resends the SAME key (the documented recovery) — never a new one", async () => {
    const s = script([(c) => (c.method === "POST" && c.url.endsWith("/orders") ? json(200, { ...order("delivered"), replayed: true }) : null), () => json(200, { delivery: { codes: [{ code: "GIFT-1" }] } })]);
    await aphroGift({ cfg, fetch: s.f }).check(REF);
    expect((s.calls[0]!.body as { idempotencyKey: string }).idempotencyKey).toBe(REF.reference);
  });
  it("with an order id, a check is a GET of that order; a refused read proves nothing (uncertain)", async () => {
    const s = script([(c) => (c.method === "GET" && c.url.endsWith("/orders/ord_1") ? json(200, order("failed").order) : null)]);
    expect(await aphroGift({ cfg, fetch: s.f }).check({ ...REF, supplierOrderId: "ord_1" })).toMatchObject({ kind: "failed" });
    expect(await aphroGift({ cfg, fetch: script([() => json(400, {})]).f }).check({ ...REF, supplierOrderId: "ord_1" })).toMatchObject({ kind: "uncertain" });
  });
  it("reads the prepaid balance", async () => {
    expect(await aphroGift({ cfg, fetch: script([() => json(200, { balanceMinor: 500000, currency: "NGN" })]).f }).balance()).toEqual({ minor: 500000, currency: "NGN" });
  });
  it("webhook signature: HMAC of t.body with the secret, within 5 minutes", () => {
    const now = 1_766_000_000_000;
    const body = JSON.stringify({ id: "evt_1", type: "order.item.delivered" });
    const t = String(Math.floor(now / 1000));
    const sig = createHmac("sha256", "whsec_aphro").update(`${t}.${body}`).digest("hex");
    expect(verifyAphroSignature(body, `t=${t},v1=${sig}`, "whsec_aphro", now)).toBe(true);
    expect(verifyAphroSignature(body + " ", `t=${t},v1=${sig}`, "whsec_aphro", now)).toBe(false);
    expect(verifyAphroSignature(body, `t=${t},v1=${sig}`, "another", now)).toBe(false);
    expect(verifyAphroSignature(body, `t=${t},v1=${sig}`, "whsec_aphro", now + 301_000)).toBe(false);
    expect(verifyAphroSignature(body, null, "whsec_aphro", now)).toBe(false);
  });
  it("is configured only with a key", () => {
    expect(supplierConfigured("aphrogift", { APHROGIFT_API_KEY: "ak_live_0123456789abcdef" })).toBe(true);
    expect(supplierConfigured("aphrogift", {})).toBe(false);
  });
});

describe("DT One adapter (developers.dtone.com)", () => {
  const cfg = dtOneConfig({ DTONE_API_KEY: "key_12345678", DTONE_API_SECRET: "sec_12345678" });
  const tx = (status: string, pin: string | null = null) => ({ id: 9001, external_id: REF.reference, status: { id: 1, message: status, class: { id: 1, message: status } }, pin: { code: pin, serial: pin ? "SER1" : null }, prices: { wholesale: { unit_type: "CURRENCY", unit: "USD", amount: 10.11 } } });
  const ref = { ...REF, supplierProductId: "28524" };

  it("pre-production unless DTONE_ENV=production; Basic auth with key:secret", async () => {
    expect(cfg.apiBase).toBe("https://preprod-dvs-api.dtone.com/v1");
    expect(dtOneConfig({ DTONE_ENV: "production" }).apiBase).toBe("https://dvs-api.dtone.com/v1");
    const s = script([() => json(201, tx("COMPLETED", "PIN-1"))]);
    await dtOne({ cfg, fetch: s.f }).submit(ref);
    expect(s.calls[0]!.url).toBe("https://preprod-dvs-api.dtone.com/v1/async/transactions");
    expect(s.calls[0]!.headers.Authorization).toBe(`Basic ${Buffer.from("key_12345678:sec_12345678").toString("base64")}`);
    expect(s.calls[0]!.body).toEqual({ external_id: REF.reference, product_id: 28524, auto_confirm: true });
  });
  it("COMPLETED with a PIN is delivered, with the wholesale cost exact", async () => {
    expect(await dtOne({ cfg, fetch: script([() => json(201, tx("COMPLETED", "PIN-1"))]).f }).submit(ref)).toMatchObject({ kind: "delivered", code: { code: "PIN-1", serial: "SER1" }, supplierOrderId: "9001", cost: { minor: 1011, currency: "USD" } });
  });
  it("CONFIRMED / SUBMITTED is pending; DECLINED / REJECTED-… is failed", async () => {
    expect(await dtOne({ cfg, fetch: script([() => json(201, tx("SUBMITTED"))]).f }).submit(ref)).toMatchObject({ kind: "pending" });
    expect(await dtOne({ cfg, fetch: script([() => json(201, tx("COMPLETED"))]).f }).submit(ref)).toMatchObject({ kind: "pending" });
    expect(await dtOne({ cfg, fetch: script([() => json(200, tx("REJECTED-INVALID-PRODUCT"))]).f }).submit(ref)).toMatchObject({ kind: "failed" });
  });
  it("0358: a top-up names its recipient as credit_party_identifier and is delivered on COMPLETED without a PIN", async () => {
    const s = script([() => json(201, tx("COMPLETED"))]);
    const out = await dtOne({ cfg, fetch: s.f }).submit({ ...ref, creditParty: { mobile_number: "+2348031234567" } });
    expect(s.calls[0]!.body).toEqual({ external_id: REF.reference, product_id: 28524, auto_confirm: true, credit_party_identifier: { mobile_number: "+2348031234567" } });
    expect(out).toMatchObject({ kind: "delivered", code: null, supplierOrderId: "9001", status: "COMPLETED" });
  });
  it("0358 teeth: a top-up still SUBMITTED is pending, and a gift card COMPLETED without a PIN is still not delivered", async () => {
    expect(await dtOne({ cfg, fetch: script([() => json(201, tx("SUBMITTED"))]).f }).submit({ ...ref, creditParty: { account_number: "4501234567" } })).toMatchObject({ kind: "pending" });
    expect(await dtOne({ cfg, fetch: script([() => json(201, tx("COMPLETED"))]).f }).submit(ref)).toMatchObject({ kind: "pending" });
  });
  it("🔴 a duplicate external_id (1007001) is not a failure: the first transaction is read back by external_id", async () => {
    const s = script([(c) => (c.method === "POST" ? json(400, { errors: [{ code: 1007001, message: "Transaction external ID has already been used" }] }) : null), (c) => (c.url.includes(`/transactions?external_id=${REF.reference}`) ? json(200, [tx("COMPLETED", "PIN-9")]) : null)]);
    expect(await dtOne({ cfg, fetch: s.f }).submit(ref)).toMatchObject({ kind: "delivered", code: { code: "PIN-9" } });
  });
  it("🔴 a 5xx or a timeout is uncertain; a check with no id asks by external_id (never buys)", async () => {
    expect(await dtOne({ cfg, fetch: script([() => json(502, {})]).f }).submit(ref)).toMatchObject({ kind: "uncertain" });
    const s = script([() => json(200, [])]);
    expect(await dtOne({ cfg, fetch: s.f }).check(ref)).toMatchObject({ kind: "uncertain" });
    expect(s.calls.every((c) => c.method === "GET")).toBe(true);
  });
  it("a 4xx other than a duplicate is a definite failure; balance wording alerts the admin", async () => {
    expect(await dtOne({ cfg, fetch: script([() => json(400, { errors: [{ code: 1000400, message: "Insufficient balance" }] })]).f }).submit(ref)).toMatchObject({ kind: "failed", insufficientBalance: true });
    expect(await dtOne({ cfg, fetch: script([() => json(404, { errors: [{ code: 1, message: "Product not found" }] })]).f }).submit(ref)).toMatchObject({ kind: "failed", insufficientBalance: false });
  });
  it("reads the USD balance exactly", async () => {
    expect(await dtOne({ cfg, fetch: script([() => json(200, [{ unit_type: "CURRENCY", unit: "USD", available: 1234.5 }])]).f }).balance()).toEqual({ minor: 123450, currency: "USD" });
  });
});
