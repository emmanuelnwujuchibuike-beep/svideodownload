import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { planSeesAd } from "@/lib/monetization/plan-ads";

/**
 * Owner, 2026-10-14: "I see empty ad slot in feed … reels and feed ad can show on
 * Pro but not on Business plan". The HilltopAds feed wrapper labelled itself
 * "Sponsored" for everyone while its unit drew only for the free plan, and the
 * feed_inline slot held a 250px box open when its unit never answered.
 */
const code = (f: string) => readFileSync(path.resolve(process.cwd(), f), "utf8");

describe("feed ads: no empty slot, Pro yes, Business no", () => {
  it("the plan rule: Pro sees the feed and reels ads, Business sees none", () => {
    expect(planSeesAd("pro", "feed_inline")).toBe(true);
    expect(planSeesAd("pro", "reels_interstitial")).toBe(true);
    expect(planSeesAd("business", "feed_inline")).toBe(false);
    expect(planSeesAd("business", "reels_interstitial")).toBe(false);
  });

  it("HilltopAds is gone from the feed (owner, 2026-12-05): no unit of its own beside the feed_inline slot", () => {
    const feed = code("features/feed/smart-feed.tsx");
    expect(feed).not.toMatch(/hilltop/i);
  });

  it("🔴 the feed_inline slot gives up its reserved box when no answer comes", () => {
    const s = code("features/feed/feed-ad-slot.tsx");
    expect(s).toMatch(/setFilled\(\(f\) => \(f === null \? false : f\)\), RESERVE_FOR_MS\)/);
    // the full-width post-like row (2026-10-22) is drawn only for a slot that has not turned out empty
    expect(s).toContain('filled !== false && "border-t border-frenz-line bg-frenz-card max-sm:-mx-3"');
    // and its Sponsored line only once an ad is there
    expect(s).toMatch(/\{filled \? <p[^>]*>Sponsored<\/p> : null\}/);
    expect(code("features/monetization/ad-surface.tsx")).toMatch(/if \(noProvider\) onResolved\?\.\(false\)/);
  });
});
