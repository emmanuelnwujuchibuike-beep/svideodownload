import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { afterPageLoad, resetWarmQueueForTests } from "@/features/app-shell/warm-routes";

const code = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

/*
  Owner, 2026-10-26: "the download page and landing page are taking time to load on first load and every load".
  Measured cold on production (Pixel 7, 4x CPU, 1.6 Mbps): the landing's load event at 17.7 s, because six other
  routes (/history, /wallpapers, /quests, /exclusive, /ai, /advertise/campaigns) were prefetched — payload plus
  ~60 JS chunks — WHILE the page was still loading. A warm-up may only start after `load`.
*/

/** A source file whose warm-up can fire before the page has loaded. */
function warmsBeforeLoad(src: string): boolean {
  return /requestIdleCallback\(\s*warm/.test(src) || /setTimeout\(\s*warm/.test(src);
}

/** A plain next/link with Next's default (viewport) prefetch — it fires during load. */
function hasViewportPrefetchLink(src: string): boolean {
  return [...src.matchAll(/<Link\b[^>]*?>/gs)].some((m) => !/prefetch=\{false\}/.test(m[0]));
}

/** The nav's warm-up effect calls router.prefetch on a line BEFORE it hands the rest to afterPageLoad. */
function navPrefetchesAtMount(src: string): boolean {
  // 2026-11-01: one afterPageLoad per tab (the warm-up queue) — the rule is unchanged: nothing prefetched before it
  const i = src.indexOf("afterPageLoad(");
  if (i < 0) return true;
  const effectStart = src.lastIndexOf("useEffect(", i);
  return /router\.prefetch\(/.test(src.slice(Math.max(0, effectStart), i));
}

/** A bottom-nav tab drawn without prefetch={false} — Next prefetches it the moment it is on screen, i.e. during load. */
function tabViewportPrefetches(src: string, label: string): boolean {
  const m = src.match(new RegExp(`<NavTab label="${label}"[^>]*>`));
  return !m || !/prefetch=\{false\}/.test(m[0]);
}

describe("route warm-ups wait for the page to load (2026-10-26)", () => {
  it("TapOnceLink's warmOnIdle goes through afterPageLoad", () => {
    const src = code("features/ui/tap-once-link.tsx");
    expect(src).toContain("return afterPageLoad(warm);");
    expect(warmsBeforeLoad(src)).toBe(false);
  });

  it("the landing's tool cards carry no viewport-prefetching Link", () => {
    expect(hasViewportPrefetchLink(code("features/downloads/home-screen.tsx"))).toBe(false);
    expect(hasViewportPrefetchLink(code("features/downloads/tool-rows.tsx"))).toBe(false);
  });

  // owner 2026-10-27: "Download and landing must load below 2s in slow 4G" — /history was still warmed at mount
  it("the bottom nav prefetches nothing before load — not even History", () => {
    const nav = code("features/app-shell/mobile-nav.tsx");
    expect(navPrefetchesAtMount(nav)).toBe(false);
    // measured 2026-10-27: the History TAB's own viewport prefetch still fired at 4.8 s, before load at 7.7 s
    expect(tabViewportPrefetches(nav, "History")).toBe(false);
  });

  // Stories Part 5: the viewer is warmed before the first tap — but only after load, and it stays out of the bundle
  it("the story viewer stays lazy and is warmed only after the page has loaded (or on a ring press)", () => {
    const row = code("features/app-shell/dashboard/stories-row.tsx");
    expect(row).not.toMatch(/^import[^\n]*["']\.\/story-viewer["']/m); // never a static import
    expect(row).toContain("return afterPageLoad(preloadStoryViewer);");
    expect(row).toContain("onPointerDown={preloadStoryViewer}");
    expect(row).toMatch(/if \(!active \|\| isSlowConnection\(\)\) return;/);
  });

  it("teeth: a History tab without prefetch={false} is caught", () => {
    expect(tabViewportPrefetches(`<NavTab label="History" href="/history" onWarm={router.prefetch} />`, "History")).toBe(true);
  });

  it("the guards fail on the shapes that shipped before", () => {
    expect(navPrefetchesAtMount(`    if (routes.includes(FIRST_WARM_ROUTE)) router.prefetch(FIRST_WARM_ROUTE);\n    return afterPageLoad(() => {`)).toBe(true);
    expect(warmsBeforeLoad("const id = w.requestIdleCallback(warm, { timeout: 4000 });")).toBe(true);
    expect(warmsBeforeLoad("const t = window.setTimeout(warm, 2000);")).toBe(true);
    expect(hasViewportPrefetchLink('<Link\n  href="/ai"\n  data-track="ai_clicked"\n>')).toBe(true);
    expect(hasViewportPrefetchLink('<Link href="/ai" prefetch={false}>')).toBe(false);
  });
});

describe("afterPageLoad", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetWarmQueueForTests();
  });

  function stubPage(readyState: DocumentReadyState) {
    const listeners: Record<string, () => void> = {};
    vi.stubGlobal("document", { readyState });
    vi.stubGlobal("window", {
      addEventListener: (t: string, cb: () => void) => (listeners[t] = cb),
      removeEventListener: (t: string) => delete listeners[t],
      requestIdleCallback: (cb: () => void) => (cb(), 1),
      cancelIdleCallback: () => {},
    });
    return listeners;
  }

  it("does nothing while the page is loading, then runs once on load", () => {
    const listeners = stubPage("loading");
    const fn = vi.fn();
    afterPageLoad(fn);
    expect(fn).not.toHaveBeenCalled();
    listeners.load!();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("runs at once when the page has already loaded (a client-side navigation)", () => {
    stubPage("complete");
    const fn = vi.fn();
    afterPageLoad(fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("a cancel before load means it never runs", () => {
    const listeners = stubPage("loading");
    const fn = vi.fn();
    afterPageLoad(fn)();
    expect(listeners.load).toBeUndefined();
    expect(fn).not.toHaveBeenCalled();
  });
});

/*
  Owner, 2026-11-01: "the landing and Download page feels slow when opening" — the landing warmed seven pages in one
  burst right after load (55 scripts, 2.9 s of main-thread blocking on a 4x-slowed phone). One queue now: one warm-up
  per idle moment, spaced, and none while the person is touching or scrolling.
*/
describe("the warm-up queue", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function freshQueue() {
    vi.useFakeTimers();
    const listeners: Record<string, () => void> = {};
    vi.stubGlobal("document", { readyState: "complete" });
    vi.stubGlobal("window", {
      addEventListener: (t: string, cb: () => void) => (listeners[t] = cb),
      removeEventListener: () => {},
      requestIdleCallback: (cb: () => void) => (cb(), 1),
    });
    vi.stubGlobal("performance", { now: () => Date.now() });
    const m = await import("@/features/app-shell/warm-routes");
    return { m, listeners };
  }

  it("runs one at a time, spaced — never the whole list in one burst (teeth: a burst would run all three at once)", async () => {
    const { m } = await freshQueue();
    const ran: string[] = [];
    for (const r of ["/history", "/profile", "/messages"]) m.afterPageLoad(() => ran.push(r));
    expect(ran).toEqual(["/history"]);
    vi.advanceTimersByTime(m.WARM_SPACING_MS);
    expect(ran).toEqual(["/history", "/profile"]);
    vi.advanceTimersByTime(m.WARM_SPACING_MS);
    expect(ran).toEqual(["/history", "/profile", "/messages"]);
  });

  it("waits while the person is scrolling or touching", async () => {
    const { m, listeners } = await freshQueue();
    const ran: string[] = [];
    m.afterPageLoad(() => ran.push("a"));
    m.afterPageLoad(() => ran.push("b"));
    expect(ran).toEqual(["a"]);
    listeners.scroll!(); // the person scrolls
    vi.advanceTimersByTime(m.WARM_SPACING_MS);
    expect(ran).toEqual(["a"]); // still quiet-waiting
    vi.advanceTimersByTime(m.WARM_QUIET_MS);
    expect(ran).toEqual(["a", "b"]);
  });

  it("the nav hands each tab to the queue on its own, History first", () => {
    const nav = code("features/app-shell/mobile-nav.tsx");
    expect(nav).toMatch(/const cancels = ordered\.map\(\(r\) => afterPageLoad\(\(\) => router\.prefetch\(r\)\)\);/);
    expect(nav).toMatch(/const ordered = \[\.\.\.\(\(routes as readonly string\[\]\)\.includes\(FIRST_WARM_ROUTE\) \? \[FIRST_WARM_ROUTE\]/);
  });
});
