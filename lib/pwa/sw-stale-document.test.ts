import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

/**
 * `networkFirst` in `public/sw/strategies.js`, exercised against the REAL file:
 * a navigation whose "network" answer actually came from the browser's HTTP
 * cache is revalidated, a fresh one is served as-is, and a transient rejection
 * is retried once before the cached page is used.
 *
 * ── The bug this pins (owner, 2026-09-13, second report of the same screen) ─
 *
 * "It shows this colourless almost blank page when I enter the browser on
 * cold start." Cloudflare rewrites the document's browser TTL to 7200 s, so
 * the phone's HTTP cache answers the worker's `fetch()` AND the navigation
 * preload with a two-hour-old document for two hours after every visit; a
 * deploy in that window leaves its hashed assets 404ing and the page paints
 * as raw text. The only trace an HTTP-cache hit leaves is its original `Date`
 * header — and that is what `networkFirst` now reads.
 *
 * Same harness shape as the other `sw-*.test.ts` files: config + cache-utils +
 * strategies loaded into a VM with a minimal ServiceWorkerGlobalScope, and the
 * strategy called directly.
 */

const SW_DIR = path.resolve(process.cwd(), "public/sw");
const ORIGIN = "https://frenz.example";

interface RequestLike {
  url: string;
  mode: string;
  method: string;
  cache?: string;
  headers: { get: (k: string) => string | null };
}

interface ResponseLike {
  ok: boolean;
  status: number;
  type: string;
  body: string;
  headers: { get: (k: string) => string | null };
  clone: () => ResponseLike;
}

function doc(body: string, dateMsAgo: number): ResponseLike {
  const date = new Date(Date.now() - dateMsAgo).toUTCString();
  const res: ResponseLike = {
    ok: true,
    status: 200,
    type: "basic",
    body,
    headers: { get: (k) => (k.toLowerCase() === "date" ? date : k.toLowerCase() === "content-type" ? "text/html" : null) },
    clone: () => ({ ...res }),
  };
  return res;
}

function navigation(): RequestLike {
  return { url: `${ORIGIN}/`, mode: "navigate", method: "GET", headers: { get: (k) => (k === "accept" ? "text/html" : null) } };
}

interface Harness {
  networkFirst: (req: RequestLike, o: Record<string, unknown>) => Promise<ResponseLike>;
  fetchRevalidated: (req: RequestLike) => Promise<ResponseLike>;
  fetchCalls: RequestLike[];
  store: Map<string, ResponseLike>;
}

function loadStrategies(script: (req: RequestLike, n: number) => ResponseLike | Promise<ResponseLike>): Harness {
  const store = new Map<string, ResponseLike>();
  const fetchCalls: RequestLike[] = [];
  const cache = {
    match: async (req: RequestLike | string) => store.get(typeof req === "string" ? req : req.url),
    put: async (req: RequestLike | string, res: ResponseLike) => {
      store.set(typeof req === "string" ? req : req.url, res);
    },
    keys: async () => [...store.keys()],
    delete: async () => true,
  };
  /** The worker builds its revalidating request with `new Request(url, init)`. */
  class RequestCtor implements RequestLike {
    url: string;
    mode = "same-origin";
    method: string;
    cache?: string;
    headers: { get: (k: string) => string | null };
    constructor(input: string | RequestLike, init: { method?: string; cache?: string; headers?: Record<string, string> } = {}) {
      // `new Request(request, init)` — the copy the worker makes for an RSC
      // fetch — keeps the original's url, method and headers.
      if (typeof input === "string") {
        this.url = input;
        this.method = init.method ?? "GET";
        const h = init.headers ?? {};
        this.headers = { get: (k) => h[k] ?? h[k.toLowerCase()] ?? null };
      } else {
        this.url = input.url;
        this.method = init.method ?? input.method;
        this.mode = input.mode;
        const h = init.headers;
        this.headers = h ? { get: (k) => h[k] ?? h[k.toLowerCase()] ?? null } : input.headers;
      }
      this.cache = init.cache;
    }
  }
  const sandbox: Record<string, unknown> = {
    URL,
    Request: RequestCtor,
    Response: class {},
    Date,
    Promise,
    Map,
    Set,
    setTimeout,
    // a real ServiceWorkerGlobalScope has it; the worker clears its navigation timers (2026-10-23)
    clearTimeout,
    caches: { open: async () => cache, match: async (req: RequestLike) => store.get(req.url), keys: async () => [] },
    fetch: async (req: RequestLike) => {
      fetchCalls.push(req);
      return script(req, fetchCalls.length);
    },
    console: { log: () => {}, warn: () => {}, error: () => {} },
  };
  sandbox.self = sandbox;
  (sandbox as { self: Record<string, unknown> }).self.location = { origin: ORIGIN, href: `${ORIGIN}/sw.js` };
  (sandbox as { self: Record<string, unknown> }).self.navigator = { onLine: true };
  (sandbox as { self: Record<string, unknown> }).self.addEventListener = () => {};
  (sandbox as { self: Record<string, unknown> }).self.registration = {};

  runInNewContext("this", sandbox);
  for (const file of ["log.js", "config.js", "cache-utils.js", "strategies.js"]) {
    runInNewContext(readFileSync(path.join(SW_DIR, file), "utf8"), sandbox, { filename: file });
  }
  const SWX = sandbox.SWX as { networkFirst: Harness["networkFirst"]; fetchRevalidated: Harness["fetchRevalidated"]; NAV_REJECT_BACKOFF_MS: number[] };
  // the real waits are 0.4/1/2/3 s (pinned below); the tests run them in a millisecond each
  SWX.NAV_REJECT_BACKOFF_MS = [1, 1, 1, 1];
  return { networkFirst: SWX.networkFirst, fetchRevalidated: SWX.fetchRevalidated, fetchCalls, store };
}

describe("networkFirst — a document from the HTTP cache is not the network's answer", () => {
  it("serves a FRESH document straight through, one request, no revalidation", async () => {
    const h = loadStrategies(() => doc("fresh", 3_000));
    const res = await h.networkFirst(navigation(), { cacheName: "pages", offlineFallback: () => doc("offline", 0) });
    expect(res.body).toBe("fresh");
    expect(h.fetchCalls).toHaveLength(1);
  });

  it("🔴 revalidates a document whose Date is older than five minutes, and serves the live one", async () => {
    const h = loadStrategies((req) => (req.cache === "no-cache" ? doc("live", 0) : doc("two-hours-old", 2 * 60 * 60 * 1000)));
    const res = await h.networkFirst(navigation(), { cacheName: "pages", offlineFallback: () => doc("offline", 0) });
    expect(res.body).toBe("live");
    expect(h.fetchCalls).toHaveLength(2);
    expect(h.fetchCalls[1]!.cache).toBe("no-cache");
    expect(h.fetchCalls[1]!.mode).not.toBe("navigate");
  });

  it("does the same when the stale document arrived through navigation PRELOAD", async () => {
    const h = loadStrategies(() => doc("live", 0));
    const res = await h.networkFirst(navigation(), {
      cacheName: "pages",
      preload: Promise.resolve(doc("preloaded-and-stale", 60 * 60 * 1000)),
      offlineFallback: () => doc("offline", 0),
    });
    expect(res.body).toBe("live");
    expect(h.fetchCalls).toHaveLength(1);
    expect(h.fetchCalls[0]!.cache).toBe("no-cache");
  });

  it("keeps the stale copy when revalidation itself fails — a document beats nothing", async () => {
    const h = loadStrategies((req) => {
      if (req.cache === "no-cache") throw new TypeError("Load failed");
      return doc("two-hours-old", 2 * 60 * 60 * 1000);
    });
    const res = await h.networkFirst(navigation(), { cacheName: "pages", offlineFallback: () => doc("offline", 0) });
    expect(res.body).toBe("two-hours-old");
  });

  it("retries ONCE after a transient rejection while online, before touching the page cache", async () => {
    const h = loadStrategies((_req, n) => {
      if (n === 1) throw new TypeError("The network connection was lost.");
      return doc("second-try", 0);
    });
    h.store.set(`${ORIGIN}/`, doc("cached-from-last-deploy", 0));
    const res = await h.networkFirst(navigation(), { cacheName: "pages", offlineFallback: () => doc("offline", 0) });
    expect(res.body).toBe("second-try");
    expect(h.fetchCalls).toHaveLength(2);
  });

  it("owner 12-01: a navigation that fails AT ONCE (the radio waking on resume) is retried until it answers — never the offline page a moment after using the app", async () => {
    const h = loadStrategies((_req, n) => {
      if (n <= 3) throw new TypeError("Load failed");
      return doc("live", 0);
    });
    const res = await h.networkFirst(navigation(), { cacheName: null, offlineFallback: () => doc("offline", 0) });
    expect(res.body).toBe("live");
    expect(h.fetchCalls).toHaveLength(4);
  });

  it("owner 12-01: the real retry waits are 0.4, 1, 2 and 3 s (about 6.5 s before giving up)", () => {
    const src = readFileSync(path.join(SW_DIR, "strategies.js"), "utf8");
    expect(src).toContain("SWX.NAV_REJECT_BACKOFF_MS = [400, 1000, 2000, 3000];");
  });

  it("owner 12-01: the offline page retries when the app comes back to the screen, has Try again, and never reloads on focus", () => {
    const src = readFileSync(path.join(SW_DIR, "routes.js"), "utf8");
    expect(src).toContain("visibilitychange");
    expect(src).toContain("Try again");
    expect(src).not.toContain('addEventListener("focus"');
  });

  it("still falls back to the cached page when the network genuinely fails twice", async () => {
    const h = loadStrategies(() => {
      throw new TypeError("Load failed");
    });
    h.store.set(`${ORIGIN}/`, doc("cached", 0));
    const res = await h.networkFirst(navigation(), { cacheName: "pages", offlineFallback: () => doc("offline", 0) });
    expect(res.body).toBe("cached");
  });

  it("🔴 v23: an RSC payload fetch is re-issued with cache: no-cache, headers intact", async () => {
    /*
      The "A new version is ready" screen (owner, 2026-09-13): a <Link> fetches
      the destination's RSC payload, the phone's HTTP cache answered with the
      two-hour-old one, and its chunk references were gone. The worker now
      revalidates that request. The copy must keep Next's routing headers, or
      the server answers with a full document instead of a payload.
    */
    const h = loadStrategies((req) => (req.cache === "no-cache" ? doc("live-rsc", 0) : doc("stale-rsc", 2 * 60 * 60 * 1000)));
    const rsc: RequestLike = {
      url: `${ORIGIN}/ai?_rsc=abc`,
      mode: "cors",
      method: "GET",
      headers: { get: (k) => (k.toLowerCase() === "rsc" ? "1" : k.toLowerCase() === "next-router-state-tree" ? "%5B%22%22%5D" : null) },
    };
    const res = await h.fetchRevalidated(rsc);
    expect(res.body).toBe("live-rsc");
    expect(h.fetchCalls).toHaveLength(1);
    expect(h.fetchCalls[0]!.cache).toBe("no-cache");
    expect(h.fetchCalls[0]!.headers.get("rsc")).toBe("1");
    expect(h.fetchCalls[0]!.headers.get("next-router-state-tree")).toBe("%5B%22%22%5D");
  });

  it("v23: falls back to the plain fetch when the revalidating one is rejected", async () => {
    const h = loadStrategies((req) => {
      if (req.cache === "no-cache") throw new TypeError("Load failed");
      return doc("plain", 0);
    });
    const rsc: RequestLike = { url: `${ORIGIN}/ai?_rsc=abc`, mode: "cors", method: "GET", headers: { get: () => null } };
    const res = await h.fetchRevalidated(rsc);
    expect(res.body).toBe("plain");
    expect(h.fetchCalls).toHaveLength(2);
  });

  it("leaves non-navigation requests alone — no retry, no Date check", async () => {
    const h = loadStrategies(() => doc("old-api", 60 * 60 * 1000));
    const req: RequestLike = { ...navigation(), url: `${ORIGIN}/api/thing`, mode: "cors" };
    const res = await h.networkFirst(req, { cacheName: null, offlineFallback: () => doc("offline", 0) });
    expect(res.body).toBe("old-api");
    expect(h.fetchCalls).toHaveLength(1);
  });
});

/*
  2026-10-23 (owner: "when I leave the PWA for a few minutes to hours and come back it gets stuck at the brand
  loader"). A connection kept across a long background can be dead while the phone still says it is online:
  a request on it neither answers nor fails. Every wait now resolves — with milliseconds standing in for the
  real 3 s / 6 s / 25 s.
*/
describe("networkFirst — a hung request never holds a navigation forever", () => {
  const never = () => new Promise<ResponseLike>(() => {});
  const fast = { preloadWaitMs: 20, retryAfterMs: 40, hardLimitMs: 400 };

  it("a navigation PRELOAD that never answers is passed over for a direct fetch", async () => {
    const h = loadStrategies(() => doc("direct", 0));
    const res = await h.networkFirst(navigation(), { cacheName: "pages", preload: never(), offlineFallback: () => doc("offline", 0), ...fast });
    expect(res.body).toBe("direct");
  });

  it("🔴 a first request that hangs is beaten by a FRESH one on a new connection", async () => {
    const h = loadStrategies((_req, n) => (n === 1 ? never() : doc("fresh-connection", 0)));
    const res = await h.networkFirst(navigation(), { cacheName: "pages", offlineFallback: () => doc("offline", 0), ...fast });
    expect(res.body).toBe("fresh-connection");
    expect(h.fetchCalls[1]!.cache).toBe("no-cache");
  });

  it("🔴 when everything hangs, the offline page (which retries itself) — never an endless wait or an old document", async () => {
    const h = loadStrategies(() => never());
    h.store.set(`${ORIGIN}/`, doc("cached-from-last-deploy", 0));
    const started = Date.now();
    const res = await h.networkFirst(navigation(), { cacheName: "pages", offlineFallback: () => doc("offline", 0), ...fast });
    expect(res.body).toBe("offline");
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("teeth: a quick answer is served at once — no retry is started", async () => {
    const h = loadStrategies(() => doc("quick", 0));
    const res = await h.networkFirst(navigation(), { cacheName: "pages", offlineFallback: () => doc("offline", 0), ...fast });
    expect(res.body).toBe("quick");
    await new Promise((r) => setTimeout(r, 80));
    expect(h.fetchCalls).toHaveLength(1);
  });
});

describe("🔴 a navigation is never answered with an RSC payload (owner, 2026-11-01: the raw `1:\"$Sreact.fragment\"` page)", () => {
  const flight = (): ResponseLike => {
    const res: ResponseLike = { ok: true, status: 200, type: "basic", body: '1:"$Sreact.fragment"', headers: { get: (k) => (k.toLowerCase() === "content-type" ? "text/x-component" : k.toLowerCase() === "date" ? new Date().toUTCString() : null) }, clone: () => ({ ...res }) };
    return res;
  };

  it("a payload answered for a page load is replaced by the document, fetched with cache: reload", async () => {
    const h = loadStrategies((req) => (req.cache === "reload" ? doc("<!DOCTYPE html>", 0) : flight()));
    const res = await h.networkFirst(navigation(), { cacheName: "pages", offlineFallback: () => doc("offline", 0) });
    expect(res.body).toBe("<!DOCTYPE html>");
    expect(h.fetchCalls[1]!.cache).toBe("reload");
    expect(h.fetchCalls[1]!.mode).not.toBe("navigate");
  });

  it("the same when it arrived through navigation preload", async () => {
    const h = loadStrategies(() => doc("<!DOCTYPE html>", 0));
    const res = await h.networkFirst(navigation(), { cacheName: "pages", preload: Promise.resolve(flight()), offlineFallback: () => doc("offline", 0) });
    expect(res.body).toBe("<!DOCTYPE html>");
  });

  it("a payload is never written to the page cache, nor served from it offline", async () => {
    const h = loadStrategies(() => flight());
    await h.networkFirst(navigation(), { cacheName: "pages", offlineFallback: () => doc("offline", 0) });
    await new Promise((r) => setTimeout(r, 20));
    expect(h.store.has(`${ORIGIN}/`)).toBe(false);
    const off = loadStrategies(() => {
      throw new TypeError("Load failed");
    });
    off.store.set(`${ORIGIN}/`, flight());
    const res = await off.networkFirst(navigation(), { cacheName: "pages", offlineFallback: () => doc("offline", 0) });
    expect(res.body).toBe("offline");
  });
});
