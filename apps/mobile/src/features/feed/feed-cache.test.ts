import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { FeedItem } from "@frenzsave/sdk";
import { beforeEach, describe, expect, it } from "vitest";

import { cachedFeed, clearFeedCache, FEED_CACHE_ITEMS, FEED_CACHE_TABS, FEED_FRESH_MS, feedSnapshot, keepFeed, lastFeed, restoreFeeds } from "./feed-cache";

/* Owner 2026-12-18: "For You, Following, Reels shouldn't load on every entry". */
const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const list = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}` }) as FeedItem);
const feed = (at: number, n = 3) => ({ items: list(n), cursor: "c", seed: "s", at });

describe("each tab keeps its list", () => {
  beforeEach(clearFeedCache);
  it("a tab you come back to shows the list you left, until it's stale", () => {
    keepFeed("for_you:feed:all|u1", feed(1_000));
    expect(cachedFeed("for_you:feed:all|u1", 1_000 + FEED_FRESH_MS - 1)?.items).toHaveLength(3);
    expect(cachedFeed("for_you:feed:all|u1", 1_000 + FEED_FRESH_MS)).toBeNull();
    expect(lastFeed("for_you:feed:all|u1")?.items).toHaveLength(3); // still shown while the fresh one loads
  });
  it("tabs and members never share a list", () => {
    keepFeed("for_you:feed:all|u1", feed(1_000));
    expect(cachedFeed("following:feed:all|u1", 1_000)).toBeNull();
    expect(cachedFeed("for_you:feed:all|u2", 1_000)).toBeNull();
    expect(cachedFeed("for_you:reel:all|u1", 1_000)).toBeNull();
  });
  it("stays small: the oldest tab goes first, and long lists are trimmed", () => {
    for (let i = 0; i <= FEED_CACHE_TABS; i++) keepFeed(`t${i}|u`, feed(1_000));
    expect(lastFeed("t0|u")).toBeNull();
    expect(lastFeed(`t${FEED_CACHE_TABS}|u`)).not.toBeNull();
    keepFeed("big|u", feed(1_000, FEED_CACHE_ITEMS + 50));
    expect(lastFeed("big|u")?.items).toHaveLength(FEED_CACHE_ITEMS);
  });
});

/** Problems with the feed hook: a tab that always fetches, or a pull-to-refresh that reuses the kept list. */
export const feedHookProblems = (src: string): string[] => {
  const out: string[] = [];
  if (!/if \(kept( \|\| opts\.wait)?\) return;/.test(src)) out.push("fetches on every entry");
  if (!/forced === key \? null : cachedFeed\(base\)/.test(src)) out.push("refresh can't bypass the kept list");
  if (!/keepFeed\(/.test(src)) out.push("never keeps a list");
  return out;
};

describe("the feed hook", () => {
  it("shows a kept list without fetching, and pull-to-refresh always fetches", () => {
    expect(feedHookProblems(read("features/feed/use-feed.ts"))).toEqual([]);
  });
  it("the check has teeth", () => {
    expect(feedHookProblems("useEffect(() => { getApi().feed(x) })")).toEqual(["fetches on every entry", "refresh can't bypass the kept list", "never keeps a list"]);
  });
  it("Reels reopens on the reel you were on", () => {
    const reels = read("app/reels.tsx");
    expect(reels).toMatch(/reelSpot\.set\(tab, activeIndex\)/);
    expect(reels).toMatch(/initialScrollIndex=/);
  });
});

/* Owner 2026-12-18: "The app still loads the loader and still loads the feed page when opening." */
describe("a cold start opens on the saved lists", () => {
  beforeEach(clearFeedCache);
  it("a saved list comes back whole, cursor and all, and follows the same freshness rule", () => {
    keepFeed("for_you:feed:all|u1:false", feed(1_000, 5));
    const saved = JSON.parse(JSON.stringify(feedSnapshot()));
    clearFeedCache();
    restoreFeeds(saved);
    expect(cachedFeed("for_you:feed:all|u1:false", 1_000)).toEqual({ items: list(5), cursor: "c", seed: "s", at: 1_000 });
    expect(cachedFeed("for_you:feed:all|u1:false", 1_000 + FEED_FRESH_MS)).toBeNull();
  });
  it("bad saved data is ignored, and a tab loaded this run wins over its saved copy", () => {
    keepFeed("a|u", feed(5_000, 2));
    restoreFeeds({ "a|u": feed(9_000, 7), "b|u": { items: "x", seed: "s", at: 1 }, "c|u": { items: [], at: 1 }, "d|u": null });
    expect(lastFeed("a|u")?.items).toHaveLength(2);
    expect(lastFeed("b|u")).toBeNull();
    expect(lastFeed("c|u")).toBeNull();
    expect(lastFeed("d|u")).toBeNull();
    restoreFeeds("garbage");
    restoreFeeds(null);
    expect(lastFeed("a|u")?.items).toHaveLength(2);
  });
  it("the feed waits for the saved sign-in and the saved lists, so it never loads twice", () => {
    const hook = read("features/feed/use-feed.ts");
    expect(hook).toMatch(/if \(kept \|\| opts\.wait\) return;/);
    const screen = read("app/(tabs)/index.tsx");
    expect(screen).toMatch(/wait: auth\.status === "loading" \|\| !feedsHydrated/);
    expect(read("app/_layout.tsx")).toMatch(/void hydrateFeeds\(\);/);
  });
  it("sign-out forgets every list, in memory and on disk", () => {
    const auth = read("auth/AuthProvider.tsx");
    const signOut = auth.slice(auth.indexOf("const signOut"));
    expect(signOut.slice(0, signOut.indexOf("}, [sb]"))).toMatch(/clearFeedCache\(\);\s*forgetSavedFeeds\(\);/);
  });
});
