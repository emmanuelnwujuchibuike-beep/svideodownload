import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it, vi } from "vitest";

/* Owner 2026-12-18: "make videos in Explore play instantly on tap and never load — unless bad network". */
const made: { uri: string; released: boolean; paused: number }[] = [];
vi.mock("expo-video", () => ({
  createVideoPlayer: ({ uri }: { uri: string }) => {
    const p = { uri, released: false, paused: 0, loop: false, release() { p.released = true; }, pause() { p.paused++; } };
    made.push(p);
    return p;
  },
}));
const { holders, holdPlayer, LEASE_MS, letGoPlayer, onPlayer, poolSize, POOL_MAX, warmPlayer } = await import("./player-pool");
const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("warm players", () => {
  it("the card's touch and the watch page share one player — made once, so it's already fetching", () => {
    const a = warmPlayer("v1");
    expect(holdPlayer("v1")).toBe(a);
    expect(made.filter((p) => p.uri === "v1")).toHaveLength(1);
    letGoPlayer("v1");
    expect((a as unknown as { paused: number }).paused).toBe(1); // leaving the page stops it
  });
  it("keeps at most POOL_MAX, releasing the one wanted longest ago — never one on screen", () => {
    vi.useFakeTimers();
    holdPlayer("on-screen");
    for (let i = 0; i < POOL_MAX + 3; i++) warmPlayer(`w${i}`);
    vi.advanceTimersByTime(LEASE_MS + 1);
    warmPlayer("next"); // the next want trims the pool
    expect(poolSize()).toBe(POOL_MAX);
    expect(made.find((p) => p.uri === "on-screen")!.released).toBe(false);
    expect(made.find((p) => p.uri === "w0")!.released).toBe(true);
    vi.useRealTimers();
  });
  it("cold start, 2026-12-19: a player handed to a card while it renders is never released before the card holds it", () => {
    vi.useFakeTimers();
    vi.advanceTimersByTime(LEASE_MS + 1); // the earlier test's players are no longer leased
    // the card renders: it gets its player (not yet held — that happens in its effect)
    const card = warmPlayer("card") as unknown as { released: boolean };
    // meanwhile the rest of the screen fills the pool past its limit
    for (let i = 0; i < POOL_MAX + 2; i++) holdPlayer(`rush${i}`);
    // teeth: before the lease, this card's player was the oldest unheld one, released here, and its effect then
    // set `muted` on a released player ("Unable to find the native shared object")
    expect(card.released).toBe(false);
    expect(holdPlayer("card")).toBe(card as never);
    for (let i = 0; i < POOL_MAX + 2; i++) letGoPlayer(`rush${i}`);
    letGoPlayer("card");
    vi.useRealTimers();
  });
  it("a released player is never a crash", () => {
    const gone = { set muted(_v: boolean) { throw new Error("Unable to find the native shared object"); } };
    expect(() => onPlayer(gone as never, (p) => { p.muted = true; })).not.toThrow();
  });
  it("every screen changes pooled players through onPlayer", () => {
    for (const f of ["features/feed/FeedCard.tsx", "app/reels.tsx", "app/watch.tsx", "features/explore/DiscoverParts.tsx"]) {
      expect(read(f), f).not.toMatch(/\bplayer\.(muted|loop|audioMixingMode|timeUpdateEventInterval)\s*=|\bplayer\.(play|pause)\(\)/);
    }
  });
});

describe("the featured preview hands its player to the watch page", () => {
  it("both hold the same player; the watch page leaving doesn't stop the preview, and the preview sees it isn't alone", () => {
    const preview = holdPlayer("feat");
    expect(holders("feat")).toBe(1);
    const watch = holdPlayer("feat"); // the tap: the watch page takes the playing player, no second fetch
    expect(watch).toBe(preview);
    expect(made.filter((p) => p.uri === "feat")).toHaveLength(1);
    expect(holders("feat")).toBe(2); // Explore blurred: not alone, so it doesn't pause
    letGoPlayer("feat"); // back from the watch page
    expect((preview as unknown as { paused: number }).paused).toBe(0);
    expect(holders("feat")).toBe(1);
  });
});

describe("Explore plays on tap", () => {
  it("a card warms its player on touch-down and opens the watch page, not the post page", () => {
    const parts = read("features/explore/DiscoverParts.tsx");
    expect(parts).toMatch(/onPressIn: \(\) => \{\s*if \(v\.mediaUrl\) warmPlayer\(v\.mediaUrl\)/);
    expect(parts).toMatch(/router\.push\("\/watch"\)/);
    expect(parts.match(/onPressIn=\{tap\.onPressIn\} onPress=\{tap\.onPress\}/g)).toHaveLength(3); // featured + grid card + tall Following card
  });
  it("the watch page plays the warmed player straight away; a spinner only after a real wait", () => {
    const w = read("app/watch.tsx");
    expect(w).toMatch(/useState\(\(\) => warmPlayer\(uri\)\)/);
    expect(w).not.toMatch(/useVideoPlayer/); // a fresh player would start fetching only now
    expect(w).toMatch(/BUFFER_GRACE_MS/);
    expect(w).toMatch(/warmPlayer\(next\.mediaUrl\)/); // the next one is warm too
  });
  it("the top of Explore is warm before anything is touched", () => {
    expect(read("app/(tabs)/explore.tsx")).toMatch(/watchList\.slice\(0, 2\)\) if \(v\.mediaUrl\) warmPlayer/);
  });
});
