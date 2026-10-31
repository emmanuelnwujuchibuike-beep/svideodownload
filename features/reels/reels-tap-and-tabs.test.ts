import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Owner 2026-10-31: "reels shows tap for sound and when you tap the video pauses and needs another tap to play, instead
 * of one tap to unmute and not pause"; "the top nav in reels pages loads full loads while navigating, they should load
 * like the bottom nav"; "it should never load video while scrolling".
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const VIEWER = read("features/feed/reel-viewer.tsx");
const FEED = read("features/reels/reels-feed.tsx");
const TABS = read("features/reels/viewer/reel-tabs.tsx");
const RING = read("features/feed/sound-ring-link.tsx");

function unmuteTapNeverPauses(src: string): boolean {
  // the muted state is read AT THE PRESS — the page-wide unlock turns the sound on before the release
  return /mutedAtPress\.current = mutedAuto;/.test(src) && /if \(mutedAuto \|\| mutedAtPress\.current\) \{[\s\S]{0,80}unmute\(\);\s*return;/.test(src);
}

function tabsLikeTheBottomNav(feed: string, tabs: string): boolean {
  return (
    // the pill moves at the tap; the deck is never blanked for a tab still loading
    /active=\{pendingTab \?\? tab\}/.test(feed) &&
    !/setSwitching\(true\)/.test(feed) &&
    !/setItems\(\[\]\)/.test(feed.slice(feed.indexOf("const switchTab"), feed.indexOf("const switchTab") + 3000)) &&
    // AI Reels warmed as Following is
    /fetchPage\("ai", 0\)/.test(feed) &&
    // the nav's press and feedback
    /<PressIcon/.test(tabs) && /haptic\("light"\)/.test(tabs) && /playSound\("tap"\)/.test(tabs)
  );
}

describe("Reels: one tap unmutes, tabs move like the bottom nav, nothing prefetched on a swipe", () => {
  it("the tap that brings the sound in never also pauses", () => {
    expect(unmuteTapNeverPauses(VIEWER)).toBe(true);
    expect(unmuteTapNeverPauses(VIEWER.replace("if (mutedAuto || mutedAtPress.current) {", "if (mutedAuto) {"))).toBe(false);
  });

  it("tabs: pill at the tap, no blank deck, AI warmed, nav feedback", () => {
    expect(tabsLikeTheBottomNav(FEED, TABS)).toBe(true);
    expect(tabsLikeTheBottomNav(FEED.replace("active={pendingTab ?? tab}", "active={tab}"), TABS)).toBe(false);
    expect(tabsLikeTheBottomNav(FEED, TABS.replace(/<PressIcon/g, "<span"))).toBe(false);
  });

  it("the sound ring is never prefetched just for being on screen", () => {
    expect(RING).not.toMatch(/<Link href=\{href\} prefetch[ >]/);
    expect(RING).toMatch(/prefetch=\{false\}/);
    expect(RING).toMatch(/if \(!href \|\| !active\) return;/);
  });
});
