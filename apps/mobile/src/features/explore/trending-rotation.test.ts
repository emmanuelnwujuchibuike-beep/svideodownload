import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import type { DiscoverVideo } from "./discover";
import { rankingSignature, shuffled, trendingFor } from "./trending-rotation";

const v = (id: string): DiscoverVideo => ({ id, title: id, thumbnailUrl: null, mediaUrl: null, viewsCount: null, durationSec: null, createdAt: null, publisher: null });
const ranking = { featured: v("r1"), trending: ["r2", "r3", "r4", "r5"].map(v) };
const SIG = rankingSignature(ranking.featured, ranking.trending);
const pool = ["n1", "n2", "n3", "n4", "n5", "n6"].map(v);
let seed = 1;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

describe("owner 2026-12-19: Trending refreshes on every entry", () => {
  it("a ranking not yet seen shows ranked, with the big #1", () => {
    const t = trendingFor(ranking, null, pool, rand);
    expect(t.mode).toBe("ranking");
    expect(t.featured?.id).toBe("r1");
    expect(t.trending.map((x) => x.id)).toEqual(["r2", "r3", "r4", "r5"]);
  });
  it("🔴 once seen: no #1 card, the same number of slots, random people outside the circle", () => {
    const t = trendingFor(ranking, SIG, pool, rand);
    expect(t.mode).toBe("fresh");
    expect(t.featured).toBeNull();
    expect(t.trending).toHaveLength(4);
    expect(t.trending.every((x) => x.id.startsWith("n"))).toBe(true);
  });
  it("🔴 each entry picks afresh (not one fixed list)", () => {
    const lists = new Set(Array.from({ length: 12 }, () => trendingFor(ranking, SIG, pool, rand).trending.map((x) => x.id).join()));
    expect(lists.size).toBeGreaterThan(1);
  });
  it("a new ranking shows ranked again", () => {
    expect(trendingFor({ ...ranking, featured: v("new1") }, SIG, pool, rand).mode).toBe("ranking");
  });
  it("a short pool is topped up from the grid's own videos, unranked — nothing invented, never a lone card", () => {
    const t = trendingFor(ranking, SIG, [v("n1"), v("r2")], rand);
    expect(t.trending.map((x) => x.id)).toContain("n1");
    expect(t.trending.length % 2).toBe(0);
    expect(t.trending.every((x) => x.id === "n1" || ranking.trending.some((r) => r.id === x.id))).toBe(true);
    expect(trendingFor({ featured: null, trending: [] }, "", pool, rand).mode).toBe("ranking");
  });
  it("the shuffle keeps every item", () => {
    expect(shuffled([1, 2, 3, 4, 5], rand).sort()).toEqual([1, 2, 3, 4, 5]);
  });
  it("the pool is people outside the circle (circle=new), and Explore uses the rotation", () => {
    const root = resolve(__dirname, "../..");
    expect(readFileSync(resolve(root, "features/explore/use-explore.ts"), "utf8")).toMatch(/circle: "new", limit: 30/);
    const page = readFileSync(resolve(root, "app/(tabs)/explore.tsx"), "utf8");
    expect(page).toMatch(/trendingFor\(ranking, seen, fy\.pool\)/);
    expect(page).toMatch(/<FeaturedVideo v=\{shownTrend\.featured\}/);
  });
});
