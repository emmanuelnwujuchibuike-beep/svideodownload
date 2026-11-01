import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

/**
 * Instant return (owner, 2026-11-01: "instant landing after a user has opened the landing in the last 1hr"), against
 * the REAL public/sw files with real Request / Response / Headers: a copy stored less than an hour ago is answered at
 * once and refreshed in the background; an older one (or none) goes to the network; only real HTML is ever stored.
 */
const SW_DIR = path.resolve(process.cwd(), "public/sw");
const ORIGIN = "https://frenz.example";

function load(fetchImpl: (req: Request) => Promise<Response>) {
  const store = new Map<string, Response>();
  const cache = {
    match: async (req: Request | string) => store.get(typeof req === "string" ? req : req.url)?.clone(),
    put: async (req: Request | string, res: Response) => void store.set(typeof req === "string" ? req : req.url, res),
    keys: async () => [...store.keys()].map((u) => new Request(u)),
    delete: async (req: Request | string) => store.delete(typeof req === "string" ? req : req.url),
  };
  const calls: string[] = [];
  const sandbox: Record<string, unknown> = {
    URL,
    Request,
    Response,
    Headers,
    Date,
    Promise,
    Map,
    Set,
    setTimeout,
    clearTimeout,
    caches: { open: async () => cache, match: async (req: Request) => store.get(req.url)?.clone(), keys: async () => [] },
    fetch: async (req: Request) => {
      calls.push(req.url);
      return fetchImpl(req);
    },
    console: { log: () => {}, warn: () => {}, error: () => {} },
  };
  sandbox.self = sandbox;
  Object.assign(sandbox, { location: { origin: ORIGIN, href: `${ORIGIN}/sw.js` }, navigator: { onLine: true }, addEventListener: () => {}, registration: {} });
  for (const file of ["log.js", "config.js", "cache-utils.js", "strategies.js"]) runInNewContext(readFileSync(path.join(SW_DIR, file), "utf8"), sandbox, { filename: file });
  const SWX = sandbox.SWX as { instantDocument: (req: Request, o: Record<string, unknown>) => Promise<Response>; PAGE_CACHE: string; INSTANT_PATHS: string[] };
  return { SWX, store, calls };
}
const html = (body: string, extra: Record<string, string> = {}) => new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8", date: new Date().toUTCString(), ...extra } });
const nav = () => new Request(`${ORIGIN}/`, { headers: { accept: "text/html" } });

describe("instant return for the landing", () => {
  it("covers only pages that are the same for everyone", () => {
    const { SWX } = load(async () => html("x"));
    expect(SWX.INSTANT_PATHS).toEqual(["/", "/history"]);
  });

  it("first visit: from the network, and the copy is stored with its time", async () => {
    const { SWX, store } = load(async () => html("<!DOCTYPE html>v1"));
    const waits: Promise<unknown>[] = [];
    const res = await SWX.instantDocument(nav(), { cacheName: "pages", offlineFallback: () => html("offline"), waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect(await res.text()).toBe("<!DOCTYPE html>v1");
    const kept = store.get(`${ORIGIN}/`);
    expect(kept && Number(kept.headers.get("x-frenz-sw-stored-at"))).toBeGreaterThan(Date.now() - 5000);
  });

  it("🔴 a return within the hour is answered from the copy at once, and the copy is refreshed in the background", async () => {
    let version = "v1";
    let slow: (() => void) | null = null;
    const { SWX, calls } = load(async () => {
      if (version === "v2") await new Promise<void>((r) => (slow = r));
      return html(`<!DOCTYPE html>${version}`);
    });
    const waits: Promise<unknown>[] = [];
    const o = { cacheName: "pages", offlineFallback: () => html("offline"), waitUntil: (p: Promise<unknown>) => waits.push(p) };
    await SWX.instantDocument(nav(), o);
    await Promise.all(waits.splice(0));
    version = "v2";
    const res = await SWX.instantDocument(nav(), o);
    // answered while the network request is still hanging
    expect(await res.text()).toBe("<!DOCTYPE html>v1");
    expect(calls.length).toBe(2);
    (slow as (() => void) | null)?.();
    await Promise.all(waits);
    const third = await SWX.instantDocument(nav(), o);
    expect(await third.text()).toBe("<!DOCTYPE html>v2");
  });

  it("a copy older than an hour is not used", async () => {
    const { SWX, store } = load(async () => html("<!DOCTYPE html>live"));
    store.set(`${ORIGIN}/`, html("<!DOCTYPE html>old", { "x-frenz-sw-stored-at": String(Date.now() - 61 * 60 * 1000) }));
    const res = await SWX.instantDocument(nav(), { cacheName: "pages", offlineFallback: () => html("offline") });
    expect(await res.text()).toBe("<!DOCTYPE html>live");
  });

  it("never stores a redirect, an error or an RSC payload", async () => {
    for (const bad of [new Response("1:\"$Sreact.fragment\"", { status: 200, headers: { "content-type": "text/x-component" } }), new Response("no", { status: 500, headers: { "content-type": "text/html" } })]) {
      const { SWX, store } = load(async () => bad.clone());
      const waits: Promise<unknown>[] = [];
      await SWX.instantDocument(nav(), { cacheName: "pages", offlineFallback: () => html("offline"), waitUntil: (p: Promise<unknown>) => waits.push(p) }).catch(() => null);
      await Promise.all(waits);
      expect(store.has(`${ORIGIN}/`)).toBe(false);
    }
  });
});
