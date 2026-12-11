import { createHmac } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { africaCheckout, isAfricanCountry } from "@/lib/payments/region";

import { resolveKorapayConfig } from "./config";
import { KorapayHttpError, KorapayLocalRefusal, createKorapayCheckout, createKorapayPayout, korapayFailureIsDefinite, korapayMajor, korapayMinor, korapayReturnUrl, mapKorapayStatus, verifyKorapayByReference, verifyKorapaySignatureWith } from "./client";
import { KORAPAY_RELAY_MARKER_HEADER, KORAPAY_RELAY_MARKER_VALUE, korapayCallNeedsRelay, korapayRelayCallAllowed, korapayRelayTarget } from "./relay";

/**
 * Korapay (owner 2026-12-11): the pure pieces every payment leans on — the webhook signature, money in minor units, the
 * return URL, the region check (device zone before IP, so a VPN can't open or shut it) and the fixed-IP payout relay.
 * Each block has a case that FAILS on a bad input.
 */

const KEY = "sk_test_0123456789abcdef";
const cfg = resolveKorapayConfig({ KORAPAY_SECRET_KEY: KEY });
const json = (body: unknown, init: { status?: number; headers?: Record<string, string> } = {}) => new Response(JSON.stringify(body), { status: init.status ?? 200, headers: { "content-type": "application/json", ...init.headers } });

afterEach(() => vi.restoreAllMocks());

describe("webhook signature — HMAC-SHA256 of JSON.stringify(data) with the secret key", () => {
  const data = { reference: "frenz_ai_plan_kp_abc12345", status: "success", amount: 10 };
  const good = createHmac("sha256", KEY).update(JSON.stringify(data)).digest("hex");
  it("the right signature passes (case-insensitive, trimmed)", () => {
    expect(verifyKorapaySignatureWith(good, data, KEY)).toBe(true);
    expect(verifyKorapaySignatureWith(` ${good.toUpperCase()} `, data, KEY)).toBe(true);
  });
  it("🔴 another key, changed data, a missing header or a missing key are all refused", () => {
    expect(verifyKorapaySignatureWith(good, data, "sk_test_somebodyelse000")).toBe(false);
    expect(verifyKorapaySignatureWith(good, { ...data, amount: 1000 }, KEY)).toBe(false);
    expect(verifyKorapaySignatureWith(null, data, KEY)).toBe(false);
    expect(verifyKorapaySignatureWith(good, data, "")).toBe(false);
    expect(verifyKorapaySignatureWith(good, undefined, KEY)).toBe(false);
    expect(verifyKorapaySignatureWith(good.slice(0, 10), data, KEY)).toBe(false);
  });
});

describe("money — whole minor units, never a float", () => {
  it("major ↔ minor exactly", () => {
    expect(korapayMajor(1999, "USD")).toBe(19.99);
    expect(korapayMinor("19.99", "USD")).toBe(1999);
    expect(korapayMinor(19.9, "usd")).toBe(1990);
    expect(korapayMinor("2000.00", "NGN")).toBe(200_000);
    expect(korapayMinor(10, "GHS")).toBe(1000);
  });
  it("🔴 junk, three decimals, negatives and unknown currencies are null / refused", () => {
    for (const v of ["19.999", "-5", "1e3", "", null, Number.NaN, "abc"]) expect(korapayMinor(v, "USD"), String(v)).toBeNull();
    expect(korapayMinor("10", "JPY")).toBeNull();
    expect(korapayMinor("10", null)).toBeNull();
    expect(() => korapayMajor(0, "USD")).toThrow(KorapayLocalRefusal);
    expect(() => korapayMajor(10.5, "USD")).toThrow(KorapayLocalRefusal);
    expect(() => korapayMajor(100, "XYZ")).toThrow(KorapayLocalRefusal);
  });
  it("statuses: only success is success; anything unknown is pending, never final", () => {
    expect(mapKorapayStatus("success")).toBe("success");
    expect(mapKorapayStatus("failed")).toBe("failed");
    expect(mapKorapayStatus("expired")).toBe("abandoned");
    for (const s of ["processing", "pending", "", undefined, "SUCCESSFULLY_REVERSED"]) expect(mapKorapayStatus(s), String(s)).toBe("pending");
  });
  it("a refusal is definite only for a 4xx or a local refusal; 5xx, timeouts and anything else are unknown", () => {
    expect(korapayFailureIsDefinite(new KorapayHttpError("bad", 400))).toBe(true);
    expect(korapayFailureIsDefinite(new KorapayLocalRefusal("no key"))).toBe(true);
    expect(korapayFailureIsDefinite(new KorapayHttpError("down", 502))).toBe(false);
    expect(korapayFailureIsDefinite(Object.assign(new Error("aborted"), { name: "TimeoutError" }))).toBe(false);
    expect(korapayFailureIsDefinite(new SyntaxError("html page"))).toBe(false);
  });
});

describe("the return URL carries OUR reference", () => {
  it("added with ? or &, encoded; an existing reference is kept", () => {
    expect(korapayReturnUrl("https://www.frenzsave.com/ai/usage", "frenz_a_kp_1")).toBe("https://www.frenzsave.com/ai/usage?reference=frenz_a_kp_1");
    expect(korapayReturnUrl("https://www.frenzsave.com/pro?x=1", "a b")).toBe("https://www.frenzsave.com/pro?x=1&reference=a%20b");
    expect(korapayReturnUrl("https://x.co/?reference=keep", "new")).toBe("https://x.co/?reference=keep");
  });
});

describe("checkout — a dollar price, DCC into the member's currency, one dollar fallback", () => {
  const input = { reference: "frenz_ai_plan_kp_abcdef12", charge: { currency: "USD", amountMinor: 1000 }, email: "a@b.co", redirectUrl: "https://www.frenzsave.com/r", narration: "AI Pro", country: "NG" };
  it("asks for the local payment currency, settles in USD, and returns the hosted link", async () => {
    const f = vi.fn(async () => json({ status: true, data: { checkout_url: "https://checkout.korapay.com/x" } }));
    const out = await createKorapayCheckout(input, { cfg, fetch: f as never });
    expect(out).toEqual({ url: "https://checkout.korapay.com/x", paymentCurrency: "NGN" });
    const body = JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body).toMatchObject({ amount: 10, currency: "USD", payment_currency: "NGN", settlement_currency: "USD", reference: input.reference });
  });
  it("a DEFINITE refusal of the conversion opens the same reference once as a dollar checkout", async () => {
    const f = vi.fn().mockResolvedValueOnce(json({ status: false, message: "currency not enabled" }, { status: 400 })).mockResolvedValueOnce(json({ status: true, data: { checkout_url: "https://checkout.korapay.com/usd" } }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await createKorapayCheckout(input, { cfg, fetch: f as never })).toEqual({ url: "https://checkout.korapay.com/usd", paymentCurrency: "USD" });
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("🔴 an UNKNOWN outcome (5xx) is never retried — a second checkout could be paid twice", async () => {
    const f = vi.fn(async () => json({ status: false, message: "upstream" }, { status: 502 }));
    await expect(createKorapayCheckout(input, { cfg, fetch: f as never })).rejects.toBeInstanceOf(KorapayHttpError);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("DCC off: a plain dollar checkout; no key: refused before any call", async () => {
    const f = vi.fn(async () => json({ status: true, data: { checkout_url: "https://checkout.korapay.com/usd" } }));
    await createKorapayCheckout(input, { cfg: resolveKorapayConfig({ KORAPAY_SECRET_KEY: KEY, KORAPAY_DCC: "off" }), fetch: f as never });
    expect(JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body)).payment_currency).toBeUndefined();
    const g = vi.fn();
    await expect(createKorapayCheckout(input, { cfg: resolveKorapayConfig({}), fetch: g as never })).rejects.toBeInstanceOf(KorapayLocalRefusal);
    expect(g).not.toHaveBeenCalled();
  });
  it("verify: Korapay's paid amount in minor units; a 404 is not_found; a 5xx throws (unknown)", async () => {
    const ok = vi.fn(async () => json({ status: true, data: { reference: input.reference, payment_reference: "KPY-1", status: "success", amount: "10.00", amount_paid: "10.00", currency: "USD" } }));
    expect(await verifyKorapayByReference(input.reference, { cfg, fetch: ok as never })).toMatchObject({ status: "success", amountMinor: 1000, currency: "USD", externalId: "KPY-1" });
    const missing = vi.fn(async () => json({ status: false, message: "Transaction not found" }, { status: 404 }));
    expect((await verifyKorapayByReference(input.reference, { cfg, fetch: missing as never })).status).toBe("not_found");
    const down = vi.fn(async () => new Response("<html>bad gateway</html>", { status: 502 }));
    await expect(verifyKorapayByReference(input.reference, { cfg, fetch: down as never })).rejects.toThrow();
  });
});

describe("checkout in naira (owner 2026-12-11: the currency the account allows today)", () => {
  const input = { reference: "frenz_site_kp_abcdef12", charge: { currency: "NGN", amountMinor: 224_000 }, email: "a@b.co", redirectUrl: "https://www.frenzsave.com/r", narration: "Pro", country: "GH" };
  it("exactly that naira amount, in naira, with card + bank transfer — no conversion asked, whatever the country", async () => {
    const f = vi.fn(async () => json({ status: true, data: { checkout_url: "https://checkout.korapay.com/ngn" } }));
    expect(await createKorapayCheckout(input, { cfg, fetch: f as never })).toEqual({ url: "https://checkout.korapay.com/ngn", paymentCurrency: "NGN" });
    const body = JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body).toMatchObject({ amount: 2240, currency: "NGN", channels: ["card", "bank_transfer"] });
    expect(body.payment_currency).toBeUndefined();
    expect(body.settlement_currency).toBeUndefined();
  });
  it("🔴 a naira refusal is never retried in dollars (the attempt pinned naira — a dollar charge could never settle)", async () => {
    const f = vi.fn(async () => json({ status: false, message: "Invalid amount" }, { status: 400 }));
    await expect(createKorapayCheckout(input, { cfg, fetch: f as never })).rejects.toBeInstanceOf(KorapayHttpError);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("the currency setting: NGN unless KORAPAY_CURRENCY=USD", () => {
    expect(resolveKorapayConfig({ KORAPAY_SECRET_KEY: KEY }).currency).toBe("NGN");
    expect(resolveKorapayConfig({ KORAPAY_SECRET_KEY: KEY, KORAPAY_CURRENCY: "usd" }).currency).toBe("USD");
    expect(resolveKorapayConfig({ KORAPAY_SECRET_KEY: KEY, KORAPAY_CURRENCY: "EUR" }).currency).toBe("NGN");
  });
});

describe("the region check — the device's clock zone first, then the IP (a VPN can't fool it)", () => {
  const h = (o: { ip?: string; tz?: string }) => new Headers({ ...(o.ip ? { "cf-ipcountry": o.ip } : {}), ...(o.tz ? { cookie: `frenz_tz=${encodeURIComponent(o.tz)}` } : {}) });
  it("no pick → 400; 'world' → crypto only (409); Africa from Africa → ok with the country", () => {
    expect(africaCheckout(h({ ip: "NG" }), undefined)).toMatchObject({ ok: false, status: 400, code: "REGION_REQUIRED" });
    expect(africaCheckout(h({ ip: "NG" }), "europe")).toMatchObject({ ok: false, status: 400 });
    expect(africaCheckout(h({ ip: "NG" }), "world")).toMatchObject({ ok: false, status: 409, code: "CRYPTO_ONLY" });
    expect(africaCheckout(h({ ip: "KE" }), "africa")).toEqual({ ok: true, country: "KE" });
  });
  it("🔴 a member in Lagos on a US VPN still gets Korapay; a member in London on a Nigerian VPN is blocked", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(africaCheckout(h({ ip: "US", tz: "Africa/Lagos" }), "africa")).toMatchObject({ ok: true, country: "NG" });
    expect(africaCheckout(h({ ip: "NG", tz: "Europe/London" }), "africa")).toMatchObject({ ok: false, status: 403, code: "REGION_BLOCKED" });
    expect(africaCheckout(h({ ip: "US" }), "africa")).toMatchObject({ ok: false, status: 403 });
    expect(africaCheckout(h({}), "africa")).toMatchObject({ ok: false, status: 403 });
  });
  it("Africa is the 54 states (plus its territories), nothing else", () => {
    for (const c of ["NG", "gh", "ZA", "EG", "MA", "KE", "CI"]) expect(isAfricanCountry(c), c).toBe(true);
    for (const c of ["US", "GB", "FR", "AE", "", null]) expect(isAfricanCountry(c), String(c)).toBe(false);
  });
});

describe("payout relay — only payout calls, only through the whitelisted worker", () => {
  it("the allowlist is exactly disburse, our payout lookup and the account resolve", () => {
    expect(korapayRelayCallAllowed("POST", "/transactions/disburse")).toBe(true);
    expect(korapayRelayCallAllowed("POST", "/misc/banks/resolve")).toBe(true);
    expect(korapayRelayCallAllowed("GET", "/transactions/frenz_kpd_0123456789abcdef")).toBe(true);
  });
  it("🔴 charges, other references, traversal, queries and other methods are refused", () => {
    for (const [m, p] of [
      ["POST", "/charges/initialize"],
      ["GET", "/charges/frenz_ai_plan_kp_x"],
      ["GET", "/transactions/someone_elses_ref"],
      ["GET", "/transactions/frenz_kpd_0123456789/../../balances"],
      ["POST", "/transactions/disburse?x=1"],
      ["POST", "/transactions/disburse#x"],
      ["DELETE", "/transactions/disburse"],
      ["POST", "transactions/disburse"],
      ["POST", "/misc/banks"],
    ] as const)
      expect(korapayRelayCallAllowed(m, p), `${m} ${p}`).toBe(false);
    expect(korapayCallNeedsRelay("POST", "/charges/initialize")).toBe(false);
  });
  it("the target: off or without a worker URL → direct; on with URL + secret → the worker; on without a secret → misconfigured", () => {
    expect(korapayRelayTarget({})).toEqual({ kind: "direct" });
    expect(korapayRelayTarget({ KORAPAY_VIA_WORKER: "1" })).toEqual({ kind: "direct" });
    expect(korapayRelayTarget({ DOWNLOAD_WORKER_URL: "https://w.example", WORKER_SECRET: "s" })).toEqual({ kind: "direct" });
    expect(korapayRelayTarget({ KORAPAY_VIA_WORKER: "1", DOWNLOAD_WORKER_URL: "w.example/", WORKER_SECRET: "s" })).toEqual({ kind: "relay", url: "https://w.example/api/internal/korapay-relay", secret: "s" });
    expect(korapayRelayTarget({ KORAPAY_VIA_WORKER: "1", DOWNLOAD_WORKER_URL: "https://w.example" })).toEqual({ kind: "misconfigured" });
  });
  it("a payout through the relay: the key rides in a header (never stored on the worker); Korapay's marked answer is read", async () => {
    vi.stubEnv("KORAPAY_VIA_WORKER", "1");
    vi.stubEnv("DOWNLOAD_WORKER_URL", "https://w.example");
    vi.stubEnv("WORKER_SECRET", "shh");
    try {
      const f = vi.fn(async () => json({ status: true, data: { status: "processing" } }, { headers: { [KORAPAY_RELAY_MARKER_HEADER]: KORAPAY_RELAY_MARKER_VALUE } }));
      const out = await createKorapayPayout({ reference: "frenz_kpd_0123456789abcdef", amountMinor: 500_000, currency: "NGN", bankCode: "058", accountNumber: "0123456789", name: "Ada Obi", email: "a@b.co", narration: "Frenz withdrawal" }, { cfg, fetch: f as never });
      expect(out).toMatchObject({ status: "processing" });
      const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit & { headers: Record<string, string> }];
      expect(url).toBe("https://w.example/api/internal/korapay-relay");
      expect(init.headers).toMatchObject({ "x-worker-secret": "shh", "x-korapay-key": KEY });
      expect(JSON.parse(String(init.body))).toMatchObject({ method: "POST", path: "/transactions/disburse", body: { reference: "frenz_kpd_0123456789abcdef", destination: { amount: 5000, currency: "NGN" } } });
      // 🔴 an UNMARKED answer is the relay or the edge, not Korapay: never read as a refusal (that could pay twice)
      const edge = vi.fn(async () => json({ status: false, message: "Duplicate Transaction Reference" }, { status: 400 }));
      const e = await createKorapayPayout({ reference: "frenz_kpd_0123456789abcdef", amountMinor: 500_000, currency: "NGN", bankCode: "058", accountNumber: "0123456789", name: "Ada Obi", email: "a@b.co", narration: "x" }, { cfg, fetch: edge as never }).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(Error);
      expect(e).not.toBeInstanceOf(KorapayHttpError);
      expect(korapayFailureIsDefinite(e)).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
