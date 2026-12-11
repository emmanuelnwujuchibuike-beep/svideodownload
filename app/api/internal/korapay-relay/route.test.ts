import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The worker's half of the fixed-IP payout route. It moves money, so it fails CLOSED: only on the worker, only with the
 * shared secret, only a Korapay key, only an allowed payout call — and every answer from Korapay is marked so the caller
 * can tell Korapay's refusal from the relay's own failure.
 */

const { POST } = await import("./route");
const KEY = "sk_test_0123456789abcdef";
const call = (o: { secret?: string; key?: string; body?: unknown } = {}) =>
  POST(new Request("https://w.example/api/internal/korapay-relay", { method: "POST", headers: { "content-type": "application/json", "x-worker-secret": o.secret ?? "shh", "x-korapay-key": o.key ?? KEY }, body: JSON.stringify(o.body ?? { method: "POST", path: "/transactions/disburse", body: { reference: "frenz_kpd_0123456789abcdef" } }) }));
let upstream: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubEnv("WORKER_SECRET", "shh");
  vi.stubEnv("DOWNLOAD_WORKER_URL", "");
  upstream = vi.fn(async () => new Response(JSON.stringify({ status: true, data: { status: "processing" } }), { status: 200, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", upstream);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("korapay relay route", () => {
  it("forwards an allowed payout to Korapay with the caller's key, and marks Korapay's answer", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get("x-frenz-relay")).toBe("korapay");
    const [url, init] = upstream.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
    expect(url).toBe("https://api.korapay.com/merchant/api/v1/transactions/disburse");
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
  });
  it("Korapay's own refusal passes through, marked (so the caller may read it as definite)", async () => {
    upstream.mockResolvedValueOnce(new Response(JSON.stringify({ status: false, message: "Insufficient balance" }), { status: 400 }));
    const res = await call();
    expect(res.status).toBe(400);
    expect(res.headers.get("x-frenz-relay")).toBe("korapay");
  });
  it("🔴 a wrong secret, a non-Korapay key, a charge call or a traversal path: refused, unmarked, nothing sent", async () => {
    for (const r of [await call({ secret: "nope" }), await call({ key: "FLWSECK_TEST-x" }), await call({ body: { method: "POST", path: "/charges/initialize" } }), await call({ body: { method: "GET", path: "/transactions/frenz_kpd_0123456789/../x" } }), await call({ body: { method: "POST", path: "/transactions/disburse", extra: 1 } })]) {
      expect(r.status).toBeGreaterThanOrEqual(400);
      expect(r.headers.get("x-frenz-relay")).toBeNull();
    }
    expect(upstream).not.toHaveBeenCalled();
  });
  it("🔴 fails closed: no WORKER_SECRET → 503; running on Vercel (a worker URL is set) → 404; nothing sent", async () => {
    vi.stubEnv("WORKER_SECRET", "");
    expect((await call()).status).toBe(503);
    vi.stubEnv("WORKER_SECRET", "shh");
    vi.stubEnv("DOWNLOAD_WORKER_URL", "https://w.example");
    expect((await call()).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });
  it("an upstream timeout is 504 and UNMARKED — the payout may have gone, never read as a refusal", async () => {
    upstream.mockRejectedValueOnce(Object.assign(new Error("aborted"), { name: "TimeoutError" }));
    const res = await call();
    expect(res.status).toBe(504);
    expect(res.headers.get("x-frenz-relay")).toBeNull();
  });
});
