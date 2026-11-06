import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { relayCallAllowed, relayTarget, RELAY_KEY_HEADER, RELAY_MARKER_HEADER, RELAY_MARKER_VALUE } = await import("./relay");
const { createFlutterwaveTransfer, flutterwaveFailureIsDefinite, FlutterwaveHttpError, FlutterwaveLocalRefusal, resolveFlutterwaveAccount } = await import("./client");
const { POST } = await import("@/app/api/internal/flutterwave-relay/route");

const cfg = { secretKey: "FLWSECK-test-key" } as never;
const SAVED = { ...process.env };
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const marked = (body: unknown, status = 200) => json(body, status, { [RELAY_MARKER_HEADER]: RELAY_MARKER_VALUE });
const transfer = { reference: "ref-1", amountMinor: 100, bankCode: "044", accountNumber: "0123456789", narration: "n" };

afterEach(() => {
  process.env = { ...SAVED };
  vi.unstubAllGlobals();
});

describe("relayCallAllowed", () => {
  it("refuses anything the client does not call, and any path trick", () => {
    for (const [m, p] of [["DELETE", "/transfers"], ["POST", "/bills"], ["GET", "/balances"], ["POST", "/virtual-cards"], ["GET", "/transactions/../balances"], ["GET", "/transfers#x"], ["POST", "@evil.com/transfers"], ["GET", "/transactions\\x/verify"]] as const) {
      expect(relayCallAllowed(m, p), `${m} ${p}`).toBe(false);
    }
    expect(relayCallAllowed("POST", "/transfers")).toBe(true);
  });

  it("allows EVERY call lib/flutterwave/client.ts really makes (a new call must be added here, or it fails in production)", () => {
    const src = readFileSync("lib/flutterwave/client.ts", "utf8");
    const calls = [...src.matchAll(/await request(?:<.*?>)?\(\s*[`"]([^`"]+)[`"]\s*,\s*(\{[^}]*\})?/gs)].map((m) => ({ path: m[1]!.replace(/\$\{[^}]*\}/g, "1"), method: /method: "(\w+)"/.exec(m[2] ?? "")?.[1] }));
    expect(calls.length).toBeGreaterThanOrEqual(11);
    for (const c of calls) {
      const allowedSomehow = c.method ? relayCallAllowed(c.method, c.path) : relayCallAllowed("GET", c.path) || relayCallAllowed("POST", c.path);
      expect(allowedSomehow, `${c.method ?? "?"} ${c.path}`).toBe(true);
    }
  });
});

describe("relayTarget", () => {
  it("is direct unless switched on with a worker URL, so the worker itself and an unset switch call Flutterwave directly", () => {
    expect(relayTarget({ DOWNLOAD_WORKER_URL: "https://w.example", WORKER_SECRET: "s" }).kind).toBe("direct");
    expect(relayTarget({ FLUTTERWAVE_VIA_WORKER: "1", WORKER_SECRET: "s" }).kind).toBe("direct");
    expect(relayTarget({ FLUTTERWAVE_VIA_WORKER: "1", DOWNLOAD_WORKER_URL: "https://w.example/", WORKER_SECRET: "s" })).toEqual({ kind: "relay", url: "https://w.example/api/internal/flutterwave-relay", secret: "s" });
    expect(relayTarget({ FLUTTERWAVE_VIA_WORKER: "1", DOWNLOAD_WORKER_URL: "https://w.example" }).kind).toBe("misconfigured");
  });
});

describe("the client through the relay", () => {
  beforeEach(() => {
    process.env.FLUTTERWAVE_VIA_WORKER = "1";
    process.env.DOWNLOAD_WORKER_URL = "https://w.example";
    process.env.WORKER_SECRET = "shared";
  });

  it("sends the call to the worker, with the key in its own header and never in the body", async () => {
    const f = vi.fn(async (_u: string, _i: RequestInit) => marked({ status: "success", data: { account_name: "A B" } }));
    expect(await resolveFlutterwaveAccount("0123456789", "044", { cfg, fetch: f as never })).toBe("A B");
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://w.example/api/internal/flutterwave-relay");
    const headers = init.headers as Record<string, string>;
    expect(headers["x-worker-secret"]).toBe("shared");
    expect(headers[RELAY_KEY_HEADER]).toBe("FLWSECK-test-key");
    expect(JSON.parse(init.body as string)).toEqual({ method: "POST", path: "/accounts/resolve", body: { account_number: "0123456789", account_bank: "044" } });
    expect(init.body as string).not.toContain("FLWSECK");
  });

  it("🔴 a 4xx NOT from Flutterwave is UNKNOWN, so a payout is never retried on another rail after it", async () => {
    const err = await createFlutterwaveTransfer(transfer, { cfg, fetch: (async () => json({ error: "forbidden" }, 403)) as never }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(FlutterwaveHttpError);
    expect(flutterwaveFailureIsDefinite(err)).toBe(false);
  });

  it("Flutterwave's own 4xx through the relay stays a definite refusal, with its message", async () => {
    const err = await createFlutterwaveTransfer(transfer, { cfg, fetch: (async () => marked({ status: "error", message: "Please enable IP Whitelisting to access this service" }, 400)) as never }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FlutterwaveHttpError);
    expect(flutterwaveFailureIsDefinite(err)).toBe(true);
    expect((err as Error).message).toContain("IP Whitelisting");
  });

  it("switched on without the shared secret: nothing is sent", async () => {
    delete process.env.WORKER_SECRET;
    const f = vi.fn();
    await expect(createFlutterwaveTransfer(transfer, { cfg, fetch: f as never })).rejects.toBeInstanceOf(FlutterwaveLocalRefusal);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("POST /api/internal/flutterwave-relay", () => {
  const upstream = vi.fn();
  const call = (over: { secret?: string; key?: string; body?: unknown } = {}) =>
    POST(new Request("https://w.example/api/internal/flutterwave-relay", { method: "POST", headers: { "x-worker-secret": over.secret ?? "shared", [RELAY_KEY_HEADER]: over.key ?? "FLWSECK-k" }, body: JSON.stringify(over.body ?? { method: "POST", path: "/transfers", body: { a: 1 } }) }));

  beforeEach(() => {
    upstream.mockReset();
    vi.stubGlobal("fetch", upstream);
    delete process.env.DOWNLOAD_WORKER_URL;
    process.env.WORKER_SECRET = "shared";
  });

  it("calls Flutterwave with the given key and hands back its answer, marked", async () => {
    upstream.mockResolvedValue(json({ status: "error", message: "no" }, 400));
    const res = await call();
    expect(res.status).toBe(400);
    expect(res.headers.get(RELAY_MARKER_HEADER)).toBe(RELAY_MARKER_VALUE);
    expect(await res.json()).toEqual({ status: "error", message: "no" });
    const [url, init] = upstream.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe("https://api.flutterwave.com/v3/transfers");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer FLWSECK-k");
    expect(init.body).toBe('{"a":1}');
  });

  it.each([
    ["a wrong secret", { secret: "wrong" }, 403],
    ["a call the client never makes", { body: { method: "GET", path: "/balances" } }, 400],
    ["a path trick", { body: { method: "POST", path: "/transfers/../bills" } }, 400],
  ])("refuses %s, unmarked and without calling out", async (_n, over, status) => {
    const res = await call(over);
    expect(res.status).toBe(status);
    expect(res.headers.get(RELAY_MARKER_HEADER)).toBeNull();
    expect(upstream).not.toHaveBeenCalled();
  });

  it("fails closed with no WORKER_SECRET, and does not exist on the frontend", async () => {
    delete process.env.WORKER_SECRET;
    expect((await call()).status).toBe(503);
    process.env.WORKER_SECRET = "shared";
    process.env.DOWNLOAD_WORKER_URL = "https://w.example";
    expect((await call()).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("a timeout is unmarked: the outcome is unknown", async () => {
    upstream.mockRejectedValue(new DOMException("timed out", "TimeoutError"));
    const res = await call();
    expect(res.status).toBe(504);
    expect(res.headers.get(RELAY_MARKER_HEADER)).toBeNull();
  });
});
