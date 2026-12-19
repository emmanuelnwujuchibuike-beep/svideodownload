/** Explore in the owner's design (2026-12-19): ranks from the server's order, the design's shapes and words. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { trendingRanks } from "./discover";

const parts = readFileSync(resolve(__dirname, "DiscoverParts.tsx"), "utf8");
const screen = readFileSync(resolve(__dirname, "../../app/(tabs)/explore.tsx"), "utf8");

describe("Explore design", () => {
  it("ranks the grid after the featured #1, in the server's order", () => {
    expect([...trendingRanks({ id: "f" }, [{ id: "a" }, { id: "b" }])]).toEqual([
      ["a", 2],
      ["b", 3],
    ]);
    expect([...trendingRanks(null, [{ id: "a" }])]).toEqual([["a", 1]]);
  });

  it("never gives the featured video a second rank, and never repeats one (teeth)", () => {
    const r = trendingRanks({ id: "f" }, [{ id: "f" }, { id: "a" }]);
    expect(r.has("f")).toBe(false);
    expect(r.get("a")).toBe(2);
  });

  it("uses the design's shapes, labels and search words", () => {
    expect(parts).toMatch(/FEATURED_RATIO = 282 \/ 398/);
    expect(parts).toMatch(/CARD_RATIO = 196 \/ 193/);
    expect(parts).toMatch(/<RankPill label="#1 on Frenz" big \/>/);
    expect(parts).toMatch(/<RankPill label=\{`#\$\{rank\}`\} \/>/);
    expect(screen).toMatch(/placeholder="Search videos, creators and topics"/);
    expect(screen).toMatch(/rankOf=\{rankOf\}/);
  });
});

/* Owner 2026-12-19: every Explore tab but People uses the tall Following grid, but "only this #1 on Frenz should be
   kept the same it is and not be as other grid styles". */
describe("the #1 on Frenz card stays its own big card", () => {
  it("For You opens on FeaturedVideo, full width, never a tall grid card", () => {
    expect(screen).toContain("<FeaturedVideo v={shownTrend.featured} trending />");
    expect(screen).not.toMatch(/<TallCard[^>]*fy\.featured/);
    expect(parts).toContain('{trending ? <RankPill label="#1 on Frenz" big /> : <View />}');
  });
  it("every other video grid on Explore is the tall one", () => {
    expect(screen).not.toContain("<VideoPair");
    expect(screen.match(/<TallPair\b/g)?.length).toBe(2);
  });
});
