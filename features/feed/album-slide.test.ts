import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
  Owner, 2026-11-01: multi-video posts in the Feed and Reels must "slide smoothly … without breaking the Y axis scroll in
  the reels", "warm up the next as the first is playing", slide "instant even if the next haven't fully loaded" (the
  spinner on a dark screen when it is not ready), and "if it has already warm up before sliding it shouldn't have to load
  when entering the next".
*/

/** Just enough of an HTMLVideoElement for lib/media/warm-video.ts. */
class FakeVideo {
  muted = false;
  defaultMuted = false;
  preload = "metadata";
  readyState = 0;
  paused = true;
  currentTime = 0;
  plays = 0;
  pauses = 0;
  attrs = new Map<string, string>();
  private listeners = new Map<string, Set<() => void>>();
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  addEventListener(t: string, f: () => void) {
    (this.listeners.get(t) ?? this.listeners.set(t, new Set()).get(t)!).add(f);
  }
  removeEventListener(t: string, f: () => void) {
    this.listeners.get(t)?.delete(f);
  }
  emit(t: string) {
    for (const f of [...(this.listeners.get(t) ?? [])]) f();
  }
  play() {
    this.plays++;
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.pauses++;
    this.paused = true;
  }
}

describe("warming a clip", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("plays it muted until its first frame, then rests paused at the start — once", async () => {
    const { warmVideo, isWarming } = await import("@/lib/media/warm-video");
    const v = new FakeVideo();
    warmVideo(v as unknown as HTMLVideoElement);
    expect(v.muted).toBe(true);
    expect(v.preload).toBe("auto");
    expect(v.plays).toBe(1);
    expect(isWarming(v as unknown as HTMLVideoElement)).toBe(true);
    v.currentTime = 0.04;
    v.emit("playing");
    expect(v.paused).toBe(true);
    expect(v.currentTime).toBe(0);
    expect(isWarming(v as unknown as HTMLVideoElement)).toBe(false);
    warmVideo(v as unknown as HTMLVideoElement);
    expect(v.plays).toBe(1);
  });

  it("a slow network never leaves it running: stopped at the cap", async () => {
    const { warmVideo } = await import("@/lib/media/warm-video");
    const v = new FakeVideo();
    warmVideo(v as unknown as HTMLVideoElement);
    vi.advanceTimersByTime(4000);
    expect(v.paused).toBe(true);
  });

  it("a clip that becomes the one on screen is never paused by its warm-up (teeth: without cancelWarm it is)", async () => {
    const { cancelWarm, warmVideo } = await import("@/lib/media/warm-video");
    const kept = new FakeVideo();
    warmVideo(kept as unknown as HTMLVideoElement);
    cancelWarm(kept as unknown as HTMLVideoElement);
    void kept.play();
    kept.emit("playing");
    vi.advanceTimersByTime(5000);
    expect(kept.paused).toBe(false);

    const cut = new FakeVideo();
    warmVideo(cut as unknown as HTMLVideoElement);
    void cut.play();
    cut.emit("playing");
    expect(cut.paused).toBe(true);
  });
});

describe("Reels: an album slides on a real, warmed neighbour", () => {
  const reel = readFileSync("features/feed/reel-viewer.tsx", "utf8");
  it("the neighbours are videos keyed by album index, warmed while the reel plays", () => {
    expect(reel).toMatch(/<AlbumNeighbor\s+key=\{i\}/);
    expect(reel).toMatch(/warm=\{isActive && srcReady && !slideFade\}/);
    expect(reel).toMatch(/else if \(warm\) warmVideo\(v\);/);
    // no poster-only neighbour left
    expect(reel).not.toMatch(/AlbumNeighborPreview/);
  });
  it("the slide that slid in stays on screen and plays while the player takes over, from the same frame", () => {
    expect(reel).toMatch(/setHandoff\(target\);\s*goSlide\(dir\);\s*dragX\.set\(0\);/);
    expect(reel).toMatch(/cancelWarm\(v\);\s*v\.muted = true;\s*void v\.play\(\)/);
    expect(reel).toMatch(/if \(came && came\.currentTime > 0\.2\) v\.currentTime = came\.currentTime;/);
    // not ready: the spinner on black
    expect(reel).toMatch(/handoff && !ready \? \(\s*<span className="absolute inset-0 z-20 flex items-center justify-center bg-black">/);
  });
  it("a sideways touch is claimed on its first pixels, before the deck can scroll (teeth: the late, drag-only guard fails)", () => {
    const ok = (src: string) =>
      /if \(touchAxis\.current === "h" && e\.cancelable\) e\.preventDefault\(\);/.test(src) &&
      /axisLock\.current = touchAxis\.current \?\? \(dx > dy \? "h" : "v"\);/.test(src);
    expect(ok(reel)).toBe(true);
    expect(ok(reel.replace('if (touchAxis.current === "h" && e.cancelable) e.preventDefault();', ""))).toBe(false);
  });
});

describe("Feed: the album carousel warms its neighbours", () => {
  const car = readFileSync("features/media/media-carousel.tsx", "utf8");
  it("warms the slides either side while the post is on screen, one slide per swipe", () => {
    expect(car).toMatch(/warm=\{inView && Math\.abs\(i - index\) === 1\}/);
    expect(car).toMatch(/if \(warm && ref\.current\) warmVideo\(ref\.current\);/);
    expect(car).toMatch(/snap-center snap-always/);
  });
  it("the slide coming on screen cancels its warm-up first, and a warm-up never takes the page's player", () => {
    expect(car).toMatch(/cancelWarm\(v\);[\s\S]{0,400}v\.play\(\)/);
    expect(car).toMatch(/onPlay=\{\(e\) => isWarming\(e\.currentTarget\) \|\| claimPlayback\(e\.currentTarget\)\}/);
    expect(car).toMatch(/else if \(!isWarming\(v\)\) v\.pause\(\);/);
  });
  it("not ready on screen: the spinner, on black until there is a frame", () => {
    expect(car).toMatch(/onScreen && stalled \?/);
    expect(car).toMatch(/!hasFrame && "bg-black"/);
  });
});

/*
  The cloud review of cb7de93 (2026-11-01) — each fix held in place.
*/
describe("review fixes", () => {
  const car = readFileSync("features/media/media-carousel.tsx", "utf8");
  it("a refused play() leaves the poster — no endless spinner on black (Low Power Mode)", () => {
    expect(car).toMatch(/v\.play\(\)\.catch\(\(\) => setStalled\(false\)\)/);
    expect(car).toMatch(/releasePlayback\(e\.currentTarget\);\s*setStalled\(false\);/);
    // teeth: the empty catch that shipped
    expect(car).not.toMatch(/setStalled\(v\.readyState < 3\);\s*v\.play\(\)\.catch\(\(\) => \{\}\)/);
  });
  it("a clip still warming when it comes on screen claims the page's player", () => {
    expect(car).toMatch(/cancelWarm\(v\);\s*claimPlayback\(v\);/);
  });
  it("both new full-screen overlays pause the video underneath while open", () => {
    expect(readFileSync("features/feed/friends-prompt-sheet.tsx", "utf8")).toMatch(/useLayoutEffect\(\(\) => suspendPlayback\(\), \[\]\);/);
    const reels = readFileSync("features/sub/locked-reels.tsx", "utf8");
    expect(reels).toMatch(/const release = suspendPlayback\(\);[\s\S]{0,80}setClipLayer\(null\);\s*release\(\);/);
  });
  it("the viewer's own exclusive post: deleting or editing it updates the feed; its card is the creator's, not 'Subscribed'", () => {
    const ex = readFileSync("features/sub/exclusive-feed.tsx", "utf8");
    expect(ex).toMatch(/onDeleted=\{\(id\) => \{ seen\.current\.delete\(id\); setPosts\(\(cur\) => cur\.filter\(\(p\) => p\.id !== id\)\);/);
    expect(ex).toMatch(/onEdited=\{\(id, caption\) => setPosts/);
    expect(ex).toMatch(/isOwner: !!creator\.self,/);
    const card = readFileSync("features/feed/feed-post-card.tsx", "utf8");
    expect(card).toMatch(/\{exclusive && !item\.isOwner \? \(\s*<span[^>]*>Subscribed<\/span>/);
    expect(card).toMatch(/label="Manage post" onClick=\{\(\) => \{ setMenuOpen\(false\); exclusive\.onOpen\(\); \}\}/);
  });
  it("one copy of a locked post's labels, used by the feed card and its Reels view", () => {
    for (const f of ["features/sub/exclusive-feed.tsx", "features/sub/locked-reels.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toMatch(/lockedKindLabel\(card\)/);
      expect(src, f).toMatch(/\{unlockLine\(total\)\}/);
      expect(src, f).not.toMatch(/`Photo set · \$\{card\.items\}`/);
    }
  });
  it("no spark render branch is left in the feed stream", () => {
    const feed = readFileSync("features/feed/smart-feed.tsx", "utf8");
    expect(feed).not.toMatch(/<SparkCard card=\{slot\.card\} \/>/);
  });
});

describe("locked post labels", () => {
  it("say what the post holds, and what subscribing unlocks", async () => {
    const { lockedKindLabel, unlockLine } = await import("@/features/sub/exclusive-labels");
    expect(lockedKindLabel({ hasVideo: true, items: 1 })).toBe("Video");
    expect(lockedKindLabel({ hasVideo: true, items: 3 })).toBe("Video · 3 items");
    expect(lockedKindLabel({ hasVideo: false, items: 4 })).toBe("Photo set · 4");
    expect(lockedKindLabel({ hasVideo: false, items: 1 })).toBe("Photo");
    expect(unlockLine(1200)).toBe("Subscribe to unlock all 1,200 posts");
    expect(unlockLine(1)).toBe("Subscribe to unlock it");
    expect(unlockLine(null)).toBe("Subscribe to unlock it");
  });
});
