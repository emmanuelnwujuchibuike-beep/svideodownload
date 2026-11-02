import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { isReelPrimed, primedReelItem } from "./reel-prime-store";
import { ITEM_TTL_MS, restoreFromDevice, WARM_REELS_MAX } from "./warm-reels";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
});

const item = (id: string) => ({ id, mediaKind: "video" }) as never;

describe("Discover videos open instantly (owner 2026-11-02)", () => {
  it("an item kept on the device and still fresh opens with no request", () => {
    const now = 1_000_000;
    store.set("frenz:reel-items:v1", JSON.stringify({ a: { at: now - 1000, item: item("a") } }));
    expect(restoreFromDevice(["a", "b"], now)).toEqual(["b"]);
    expect(primedReelItem("a")?.id).toBe("a");
  });

  it("a stale one is fetched again (counts and likes go out of date)", () => {
    const now = 5_000_000;
    store.set("frenz:reel-items:v1", JSON.stringify({ c: { at: now - ITEM_TTL_MS - 1, item: item("c") } }));
    expect(restoreFromDevice(["c"], now)).toEqual(["c"]);
    expect(isReelPrimed("c")).toBe(false);
  });

  it("warms a bounded number, one request at a time, after the page has loaded — never video bytes", () => {
    expect(WARM_REELS_MAX).toBeLessThanOrEqual(12);
    const s = readFileSync("features/reels/warm-reels.ts", "utf8");
    expect(s).toContain("afterPageLoad(");
    expect(s).toContain("for (const id of todo)");
    expect(s).toContain("await fetch(`/api/posts/");
    expect(s).toContain("isSlowConnection()");
    expect(s).not.toMatch(/<video|preload=|createElement\("video"\)/);
  });

  it("the host opens a primed item without fetching", () => {
    const host = readFileSync("features/reels/in-place-reel-host.tsx", "utf8");
    const opener = host.slice(host.indexOf("setReelOpener("));
    expect(opener.indexOf("primedReelItem(id)")).toBeLessThan(opener.indexOf("fetch("));
  });

  it("Discover tiles never load a video to draw themselves", () => {
    const media = readFileSync("features/search/media.tsx", "utf8");
    // a JSX <video> element at the start of a line — comments that mention the old one don't count
    expect(media).not.toMatch(/^\s*<video\b/m);
  });
});

describe("the Download page never ships the warm-up", () => {
  it("a video tile imports only the opener, never the primed-item store", () => {
    const tile = readFileSync("features/search/video-tile.tsx", "utf8");
    const opener = readFileSync("features/reels/reel-open-store.ts", "utf8");
    expect(tile).not.toContain("reel-prime-store");
    expect(tile).not.toContain("warm-reels");
    expect(opener).not.toContain("primeReelItem");
  });
});
