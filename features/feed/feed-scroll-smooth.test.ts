import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Owner 2026-10-31: "the feed videos and cards now take time to load and play while scrolling … revert it back how it
 * was" (Feed and Exclusive), and "the very first video can still buffer before it plays" when a feed video opens Reels.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const FEED = read("features/feed/smart-feed.tsx");
const TABS = read("features/feed/feed-topbar-tabs.tsx");
const VIDEO = read("features/media/feed-video.tsx");

export function feedStaysLight(feed: string, tabs: string): string[] {
  const problems: string[] = [];
  // nothing heavy in the background while the Feed plays: no full Reels prefetch on load or on a video's play
  if (/addEventListener\("play"/.test(feed)) problems.push("a feed video's play still triggers background work");
  if (/warmReelsFully/.test(feed)) problems.push("the Feed prefetches all of Reels in the background");
  // the scroll-up tab bar's blur only while it is shown
  const bar = tabs.slice(tabs.indexOf("function ScrollUpTabs"), tabs.indexOf("function ScrollUpTabs") + 3000);
  if (/"fixed inset-x-0 top-0[^"]*backdrop-blur/.test(bar)) problems.push("the hidden scroll-up bar keeps a live backdrop blur");
  if (!/shown \? "translate-y-0 opacity-100 backdrop-blur-\[26px\]/.test(bar)) problems.push("the shown bar lost its glass");
  return problems;
}

describe("the Feed scrolls and autoplays as before", () => {
  it("does no heavy background work and blurs only a shown bar", () => {
    expect(feedStaysLight(FEED, TABS)).toEqual([]);
  });

  it("has teeth — the reverted warm-up and an always-on blur fail", () => {
    expect(feedStaysLight(FEED + `\ndocument.addEventListener("play", onPlay, true); warmReelsFully(router);`, TABS).length).toBeGreaterThan(0);
    const alwaysBlur = TABS.replace(
      "shadow-[0_1px_0_rgba(14,14,18,.04),0_10px_30px_-20px_rgba(40,30,90,.25)] dark:border-white/10",
      "shadow-[0_1px_0_rgba(14,14,18,.04),0_10px_30px_-20px_rgba(40,30,90,.25)] backdrop-blur-[26px] dark:border-white/10",
    );
    expect(feedStaysLight(FEED, alwaysBlur)).toContain("the hidden scroll-up bar keeps a live backdrop blur");
  });

  it("hands the tapped clip to Reels at its exact second, pausing the Feed's copy", () => {
    expect(VIDEO).toMatch(/data-post-video=\{postId \?\? undefined\}/);
    expect(FEED).toMatch(/savePlaybackPosition\(id, v\.currentTime, v\.duration\);\s*v\.pause\(\);/);
    expect(FEED).toMatch(/if \(!startIndex\) handOffFeedVideo\(it\.id\);\s*setReel\(/);
  });
});
