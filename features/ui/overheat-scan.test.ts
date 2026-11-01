import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE OVERHEATING SCAN (owner, 2026-11-01) — what was found, held in place
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * "I noticed a bit of over heating, especially in the reels page … scan the feed, search, discovery, friends, add
 * friends, chat, explore and all pages for any thing hidden or not that could be silently causing overheating."
 *
 * A phone heats when its GPU/CPU never get to idle. The scan found five kinds of never-idle work, and this file keeps
 * each from coming back:
 *
 *   1. LIVE BLUR WHERE THE BACKGROUND MOVES — a backdrop-filter re-blurs what is behind it on every frame. Over a
 *      playing video (Reels, the Feed's video, the story viewer, players), on a full-screen scrim, or on anything that
 *      scrolls with the page, that is every frame. Live blur is allowed only on FIXED/STICKY bars (the owner's rule,
 *      2026-10-31), plus two explicit owner asks (the PIN lock, the ad interstitial's blurred page).
 *   2. A BLURRED IMAGE BEHIND EVERY MOUNTED REEL — now plain black (owner: "use black … instead of blur").
 *   3. LOOPS THAT NEVER END — the sound disc spun forever (owner: "Make the sound disc not to spin"); decorative ring,
 *      flame, ping and drift loops now play a few cycles and rest.
 *   4. THE AUDIO ENGINE NEVER SLEPT — the tap/message sound context ran silence all session; it now suspends when idle.
 *   5. PRESENCE RE-RENDERS FOR EVERY JOIN/LEAVE ANYWHERE — now coalesced and skipped when nothing changed.
 */

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) sources(p, out);
    else if (/\.(tsx|ts)$/.test(e.name) && !/\.test\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

/** Class-list lines that carry a live backdrop blur (comments and backtick-quoted prose excluded). */
function liveBlurLines(file: string, src: string): { key: string; line: string }[] {
  const out: { key: string; line: string }[] = [];
  src.split("\n").forEach((line, i) => {
    const t = line.trim();
    if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*") || line.includes("/*") || line.includes("*/")) return;
    // a class token INSIDE a quoted class string — prose in a multi-line JSX comment has no quotes around it
    if (!/["'`](?:[^"'`]*[\s:])?backdrop-blur(?:-[a-z0-9]+|-\[[^\]]+\])?(?=[\s"'`])[^"'`]*["'`]/.test(line)) return;
    out.push({ key: `${relative(ROOT, join(ROOT, file)).replace(/\\/g, "/")}:${i + 1}`, line });
  });
  return out;
}

/** Surfaces with a PLAYING VIDEO behind their controls. */
const VIDEO_SURFACES = [
  "features/feed/reel-viewer.tsx",
  "features/reels/viewer/design.ts",
  "features/reels/viewer/reel-tabs.tsx",
  "features/reels/viewer/living-playback.tsx",
  "features/reels/viewer/social-pulse.tsx",
  "features/app-shell/dashboard/story-viewer.tsx",
  "features/media/feed-video.tsx",
  "features/media/media-carousel.tsx",
  "features/downloads/download-player.tsx",
  "features/wallpapers/wallpaper-reels.tsx",
  "features/feed/viewer-comment-bar.tsx",
  "features/sub/sub-gallery.tsx",
];

/** The only places a full-cover overlay may still blur — each an explicit owner ask. */
const OVERLAY_ALLOW = [
  "features/account/pin-lock-gate.tsx", // the lock screen hides the wallet behind it
  "features/monetization/fullscreen-interstitial.tsx", // owner 2026-09-01: "show the main size and blur the background"
];

function blurProblems(files: Record<string, string>): string[] {
  const problems: string[] = [];
  for (const [file, src] of Object.entries(files)) {
    for (const { key, line } of liveBlurLines(file, src)) {
      if (VIDEO_SURFACES.includes(file)) problems.push(`${key} blurs over a playing video`);
      else if (/\binset-0\b/.test(line) && !OVERLAY_ALLOW.includes(file)) problems.push(`${key} is a full-cover blur`);
    }
  }
  return problems;
}

describe("1 · no live blur where the background keeps moving", () => {
  const files = Object.fromEntries(["features", "components", "app"].flatMap((d) => sources(d)).map((f) => [f, read(f)]));

  it("holds across every source file", () => {
    expect(blurProblems(files)).toEqual([]);
  });

  it("has teeth: a blurred Reels chip or a blurred scrim fails", () => {
    expect(blurProblems({ "features/feed/reel-viewer.tsx": `<span className="rounded-full bg-black/40 backdrop-blur" />` })).toHaveLength(1);
    expect(blurProblems({ "features/social/x.tsx": `<div className="fixed inset-0 bg-black/50 backdrop-blur-sm" />` })).toHaveLength(1);
    expect(blurProblems({ "features/media/feed-video.tsx": `cn("backdrop-blur-md rounded-full", x)` })).toHaveLength(1);
    // a fixed bar keeps its blur, and a comment mentioning it is not a class
    expect(blurProblems({ "features/social/x.tsx": `<header className="sticky top-0 bg-card/80 backdrop-blur-xl" />\n// a \`backdrop-blur\` note` })).toEqual([]);
  });

  it("the floating nav drops its blur over Reels", () => {
    const css = read("app/globals.css");
    const i = css.indexOf("  .frenz-nav-glass.frenz-nav-glass--immersive {");
    const block = css.slice(i, css.indexOf("}", i));
    expect(block).toMatch(/backdrop-filter:\s*none/);
    expect(block).toMatch(/--nav-glass-fill:\s*0\.6/);
  });
});

describe("2 · Reels: black around the picture, a still disc", () => {
  const reel = read("features/feed/reel-viewer.tsx");
  const rail = read("features/reels/viewer/design-rail.tsx");

  it("no blurred image backdrop behind any reel", () => {
    expect(reel).not.toMatch(/scale-110 object-cover opacity-70 blur-2xl/);
    expect(reel).toContain('const LETTERBOX = "bg-black";');
  });

  it("the sound disc does not spin", () => {
    const disc = rail.slice(rail.indexOf("export function SoundDisc"));
    expect(disc).not.toMatch(/animate-\[spin/);
    expect(disc).not.toMatch(/animationPlayState/);
  });
});

describe("3 · decorative loops rest", () => {
  const css = read("app/globals.css");
  const tw = read("tailwind.config.ts");
  const finite = (src: string, decl: string) => {
    const i = src.indexOf(decl);
    return i >= 0 && !/infinite/.test(src.slice(i, src.indexOf(";", i)));
  };

  it("the avatar ring, the streak flame and its effects, and the landing CTA pan are finite", () => {
    for (const decl of [
      "animation: lux-ring-spin",
      "animation: lux-ring-breathe",
      "animation: frenz-flame 2.6s",
      "animation: frenz-flame-lick",
      "animation: frenz-flame-smoke",
      "animation: frenz-storm-strike",
      "animation: frenz-storm-rim",
      "animation: frenz-streak-spark-idle",
      "animation: ai-cta-ambient",
    ]) {
      expect(finite(css, decl), decl).toBe(true);
    }
  });

  it("the Tailwind drifts and floats are finite", () => {
    for (const name of ['float: "float', 'drift: "drift', '"drift-slow": "drift-slow', '"login-float": "login-float']) {
      const i = tw.indexOf(name);
      expect(i, name).toBeGreaterThan(-1);
      expect(tw.slice(i, tw.indexOf("\n", i)), name).not.toMatch(/infinite/);
    }
  });

  it("has teeth", () => {
    expect(finite("x { animation: lux-ring-spin 14s linear infinite; }", "animation: lux-ring-spin")).toBe(false);
  });

  it("the online dots and the connection map stop after a few beats", () => {
    expect(read("features/profile/identity-ring.tsx")).not.toMatch(/\banimate-ping\b/);
    expect(read("features/profile/creator-activity.tsx")).not.toMatch(/\banimate-ping\b/);
    expect(read("features/friends/connection-map.tsx")).not.toMatch(/spin_150s_linear_infinite/);
    expect(read("features/feed/continue-in-reels.tsx")).not.toMatch(/repeat: Infinity/);
  });
});

describe("4 · the sound engine sleeps", () => {
  const fx = read("lib/notifications/sound-fx.ts");
  it("suspends after idle and when the app is hidden, and every wake schedules the next sleep", () => {
    expect(fx).toMatch(/const IDLE_SUSPEND_MS = \d+_?\d*;/);
    expect(fx).toMatch(/audioCtx\s*\.suspend\(\)/);
    expect(fx).toMatch(/visibilityState === "hidden" && ctx\) sleepNow\(ctx\)/);
    expect(fx).toMatch(/\.then\(\(\) => scheduleSleep\(audioCtx\)\)/);
    // the plain path and the resume path both schedule it
    expect(fx.match(/scheduleSleep\(audioCtx\);/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });
});

describe("5 · presence is coalesced", () => {
  const p = read("features/friends/use-presence.ts");
  it("at most one re-render per window, and none when the online set is unchanged", () => {
    expect(p).toMatch(/const PRESENCE_COALESCE_MS = \d/);
    expect(p).toMatch(/if \(next\.size === current\.size && \[\.\.\.next\]\.every\(\(id\) => current\.has\(id\)\)\) return;/);
    expect(p).not.toMatch(/\.on\("presence", \{ event: "sync" \}, \(\) => \{\s*current = new Set/);
  });
});

describe("6 · locked Exclusive clips: a few at a time", () => {
  const clip = read("features/sub/blurred-clip.tsx");
  it("at most three decode at once; a freed slot goes to a clip still on screen", () => {
    expect(clip).toMatch(/const MAX_PLAYING = 3;/);
    expect(clip).toMatch(/if \(inView && allowed\(\) && v\.paused && claim\(v, tryPlay\)\)/);
    expect(clip).toMatch(/v\.pause\(\);\s*release\(v\);/);
  });
  // 2026-11-01 audit: a full-screen viewer over the feed — the feed's clips still "intersect", so they kept the slots
  it("a full-screen viewer owns the slots: clips outside its layer may not play, and it clears the layer on close", () => {
    expect(clip).toMatch(/const allowed = \(\) => !layer \|\| layer\.contains\(v\);/);
    expect(clip).toMatch(/layerWatchers\.delete\(onLayer\)/);
    const reels = read("features/sub/locked-reels.tsx");
    expect(reels).toMatch(/setClipLayer\(root\.current\);[\s\S]{0,200}return \(\) => \{\s*setClipLayer\(null\);/);
    // only the pages near the one on screen mount their media
    expect(reels).toMatch(/near=\{Math\.abs\(i - at\) <= NEAR\}/);
    expect(reels).toMatch(/\{near \? <BlurredSlides/);
  });
});

/*
  2026-11-01, the verification audit (owner: "Complete verification of the overheating optimisation batch"): more work
  that never idled, found after the first scan.
*/
describe("7 · the post-batch audit", () => {
  it("a locked album's slide clock runs only while the album is on screen", () => {
    const slides = read("features/sub/blurred-slides.tsx");
    const ok = (src: string) => /run\(visible\);/.test(src) && !/const tick = window\.setInterval/.test(src);
    expect(ok(slides)).toBe(true);
    // teeth: the always-on clock that shipped fails
    expect(ok(`${slides}\n    const tick = window.setInterval(() => {}, 250);`)).toBe(false);
  });

  it("the Reels colour sampler waits for a hidden tab to come back instead of polling, and gives up on a stalled clip", () => {
    const living = read("features/reels/viewer/use-living-interface.ts");
    const at = living.indexOf("if (document.hidden) {");
    const hiddenBranch = living.slice(at, living.indexOf("}", at));
    expect(hiddenBranch).toMatch(/addEventListener\("visibilitychange", onVisible\)/);
    expect(hiddenBranch).not.toMatch(/setTimeout/);
    expect(living).toMatch(/if \(\+\+notReady < MAX_NOT_READY\)/);
    expect(living).toMatch(/removeEventListener\("visibilitychange", onVisible\)/);
  });

  it("wallpaper Reels: the button sheen is finite and only nearby wallpapers mount their full image", () => {
    const wr = read("features/wallpapers/wallpaper-reels.tsx");
    expect(wr).not.toMatch(/animate-\[shimmer_[^\]]*infinite\]/);
    expect(wr).toMatch(/\{Math\.abs\(i - index\) <= 2 \? \(\s*\/\/ eslint-disable-next-line @next\/next\/no-img-element\s*<img\s*src=\{w\.url\}/);
  });
});
