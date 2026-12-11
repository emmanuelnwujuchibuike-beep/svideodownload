import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

/**
 * The PWA's slow open (owner, 2026-12-11: "the pwa takes too long to open … on browser the download page opens faster
 * than on pwa"). /launch.html waited for its wordmark animation and only THEN asked for /downloads. Now it asks the worker
 * to start that page at once (strategies.js launchPrefetch) and the hand-off's navigation takes the held answer
 * (takeLaunchDoc). Exercised against the REAL worker file in a VM, the harness the other sw-*.test.ts files use.
 */
const ROOT = process.cwd();
const SW_DIR = path.resolve(ROOT, "public/sw");
const ORIGIN = "https://frenz.example";

type Res = {
  ok: boolean;
  redirected: boolean;
  status: number;
  headers: { get: (k: string) => string | null };
  body: string;
};
const res = (body: string, o: Partial<Res> & { type?: string } = {}): Res => ({
  ok: o.ok ?? true,
  redirected: o.redirected ?? false,
  status: o.status ?? 200,
  body,
  headers: {
    get: (k) =>
      k.toLowerCase() === "content-type"
        ? (o.type ?? "text/html; charset=utf-8")
        : null,
  },
});

function load(answer: () => Res | Promise<Res>) {
  const fetches: { url: string; init: Record<string, unknown> }[] = [];
  const sandbox: Record<string, unknown> = {
    URL,
    Request: class {},
    Response: class {},
    Date,
    Promise,
    Map,
    Set,
    setTimeout,
    clearTimeout,
    caches: {
      open: async () => ({}),
      match: async () => undefined,
      keys: async () => [],
    },
    fetch: async (url: string, init: Record<string, unknown>) => {
      fetches.push({ url: url.replace(ORIGIN, ""), init });
      return answer();
    },
    console: { log: () => {}, warn: () => {}, error: () => {} },
  };
  sandbox.self = sandbox;
  Object.assign(sandbox, {
    location: { origin: ORIGIN, href: `${ORIGIN}/sw.js` },
    navigator: { onLine: true },
    addEventListener: () => {},
    registration: {},
  });
  for (const file of ["log.js", "config.js", "cache-utils.js", "strategies.js"])
    runInNewContext(readFileSync(path.join(SW_DIR, file), "utf8"), sandbox, {
      filename: file,
    });
  const SWX = sandbox.SWX as {
    launchPrefetch: (url: string) => Promise<void>;
    takeLaunchDoc: (req: { url: string }) => Promise<Res | null> | null;
  };
  return { SWX, fetches };
}

describe("the launch prefetch — /downloads starts while the wordmark assembles", () => {
  it("fetches the page at once, with the member's cookies, and hands it to that one navigation", async () => {
    const { SWX, fetches } = load(() => res("<html>downloads</html>"));
    await SWX.launchPrefetch("/downloads");
    expect(fetches).toHaveLength(1);
    expect(fetches[0]!.url).toBe("/downloads");
    expect(fetches[0]!.init.credentials).toBe("include");
    const taken = await SWX.takeLaunchDoc({ url: `${ORIGIN}/downloads` });
    expect(taken?.body).toBe("<html>downloads</html>");
    // taken ONCE: the next open of the page goes to the network
    expect(SWX.takeLaunchDoc({ url: `${ORIGIN}/downloads` })).toBeNull();
  });

  it("another path, or another origin, never gets the held page", async () => {
    const { SWX, fetches } = load(() => res("<html>downloads</html>"));
    await SWX.launchPrefetch("https://evil.example/downloads");
    expect(fetches).toHaveLength(0);
    await SWX.launchPrefetch("/downloads");
    expect(SWX.takeLaunchDoc({ url: `${ORIGIN}/history` })).toBeNull();
  });

  it("🔴 teeth: a redirect, an error or a non-HTML answer is NOT used — the navigation goes to the network as before", async () => {
    for (const bad of [
      res("", { redirected: true }),
      res("", { ok: false, status: 500 }),
      res("{}", { type: "application/json" }),
    ]) {
      const { SWX } = load(() => bad);
      await SWX.launchPrefetch("/downloads");
      expect(
        await SWX.takeLaunchDoc({ url: `${ORIGIN}/downloads` }),
      ).toBeNull();
    }
  });

  it("a network failure is swallowed (null), never a failed launch", async () => {
    const { SWX } = load(() => Promise.reject(new Error("offline")));
    await SWX.launchPrefetch("/downloads");
    expect(await SWX.takeLaunchDoc({ url: `${ORIGIN}/downloads` })).toBeNull();
  });

  it("is wired end to end: launch.html posts it, the worker's message handler runs it, the navigation route takes it", () => {
    const launch = readFileSync(path.join(ROOT, "public/launch.html"), "utf8");
    expect(launch).toMatch(
      /postMessage\(\{ type: "frenz-launch-prefetch", url: next \}\)/,
    );
    // posted BEFORE the animation's wait starts (ASM_MS), not after it
    expect(launch.indexOf('"frenz-launch-prefetch"')).toBeLessThan(
      launch.indexOf("var ASM_MS"),
    );
    expect(readFileSync(path.join(SW_DIR, "lifecycle.js"), "utf8")).toContain(
      'event.data.type === "frenz-launch-prefetch"',
    );
    expect(readFileSync(path.join(SW_DIR, "routes.js"), "utf8")).toContain(
      "SWX.takeLaunchDoc(req)",
    );
  });
});
