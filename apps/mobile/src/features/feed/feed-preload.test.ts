import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { feedBootReady, WARM_AHEAD, WARM_BEHIND, warmVideoIds } from "./feed-state";

/* Owner 2026-12-18: "I want the feed video to load before it opens like TikTok — it opens and instantly media start
   playing". */
const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const feed = (pattern: string) => pattern.split("").map((c, i) => ({ id: `p${i}`, video: c === "v" }));

describe("warm feed videos", () => {
  it("loads the one in view, the next ones and the last one", () => {
    expect(warmVideoIds(feed("vvvvvv"), 0, "p2")).toEqual(["p1", "p2", "p3", "p4"]);
    expect(WARM_AHEAD + WARM_BEHIND + 1).toBeLessThanOrEqual(4); // never a feed full of decoders
  });
  it("before anything is in view, starts with the first video from the top — so the first one is ready at launch", () => {
    expect(warmVideoIds(feed("ppvpv"), 0, null)).toEqual(["p2", "p4"]);
    expect(warmVideoIds(feed("vpvpv"), 1, null)).toEqual(["p0", "p2", "p4"]);
  });
  it("is empty with no videos, and skips non-video posts", () => {
    expect(warmVideoIds(feed("ppp"), 0, null)).toEqual([]);
    expect(warmVideoIds(feed("vpvppv"), 0, "p0")).toEqual(["p0", "p2", "p5"]);
  });
});

describe("the feed opens already playing", () => {
  const base = { status: "ready", wantsSignIn: false, firstVideoAt: 0, firstFramed: false };
  it("waits for the first video's first frame when a video is at the top", () => {
    expect(feedBootReady(base)).toBe(false);
    expect(feedBootReady({ ...base, firstFramed: true })).toBe(true);
    expect(feedBootReady({ ...base, status: "loading", firstFramed: true })).toBe(false);
  });
  it("doesn't wait when there's nothing to wait for", () => {
    expect(feedBootReady({ ...base, firstVideoAt: -1 })).toBe(true);
    expect(feedBootReady({ ...base, firstVideoAt: 4 })).toBe(true);
    expect(feedBootReady({ ...base, status: "error" })).toBe(true);
    expect(feedBootReady({ ...base, status: "loading", wantsSignIn: true })).toBe(true);
  });
  it("the home feed warms videos and tells the loader", () => {
    const home = read("app/(tabs)/index.tsx");
    expect(home).toMatch(/warm=\{warm\.has\(item\.id\)\}/);
    expect(home).toMatch(/markFeedReady\(\)/);
    expect(home).toMatch(/Image\.prefetch/);
  });
  it("a warm video hides behind its poster until its first frame (no black flash)", () => {
    const card = read("features/feed/FeedCard.tsx");
    expect(card).toMatch(/onFirstFrameRender=/);
    expect(card).toMatch(/poster && !framed \?/);
  });
});

describe("the video that plays is the one you're looking at", () => {
  it("the video covering half the screen wins; else the first one wholly on screen; else none", async () => {
    const { pickInView, COVER_PERCENT } = await import("./feed-state");
    expect(pickInView(["tall"], ["short-above"])).toBe("tall");
    expect(pickInView([], ["a", "b"])).toBe("a");
    expect(pickInView([], [])).toBeNull();
    expect(COVER_PERCENT).toBe(50); // two videos can't both cover more than half the screen
  });
  it("the feed watches screen coverage, not 'the first video 60% visible' (which kept a scrolled-past video playing)", () => {
    const home = read("app/(tabs)/index.tsx");
    expect(home).toContain("viewabilityConfigCallbackPairs={viewPairs}");
    expect(home).toMatch(/viewAreaCoveragePercentThreshold: COVER_PERCENT/);
    expect(home).not.toMatch(/viewableItems\.find\(\(v\) => v\.isViewable && v\.item && isVideo\(v\.item\)\)/);
  });
});
