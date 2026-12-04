import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  HERO_VIDEO_DEFAULTS,
  HERO_VIDEO_MAX_SECONDS,
  embedOnlyProblem,
  heroVideoRatio,
  measuredVideoProblem,
  normalizeHeroVideos,
  publicHeroVideos,
  settingsProblem,
  videoFileProblem,
} from "./model";

const ok = { video: "https://cdn.example.com/a.mp4", poster: "https://cdn.example.com/a.webp", width: 1920, height: 1080, duration: 24 };
const ROOT = path.resolve(__dirname, "../..");

describe("hero videos — the config", () => {
  it("ships OFF with two empty slots, so the pages keep their hero until someone fills them", () => {
    expect(HERO_VIDEO_DEFAULTS.enabled).toBe(false);
    expect(HERO_VIDEO_DEFAULTS.slides).toHaveLength(2);
    expect(publicHeroVideos(HERO_VIDEO_DEFAULTS)).toEqual([]);
  });

  it("never holds more than two slides (owner: only 2 video slides)", () => {
    const s = normalizeHeroVideos({ enabled: true, slides: [ok, ok, ok, ok] });
    expect(s.slides).toHaveLength(2);
    expect(publicHeroVideos(s)).toHaveLength(2);
  });

  it("stores only https links — anything else becomes empty", () => {
    const s = normalizeHeroVideos({ enabled: true, slides: [{ ...ok, video: "http://x.com/a.mp4" }, { ...ok, poster: "javascript:alert(1)" }] });
    expect(s.slides[0]!.video).toBe("");
    expect(s.slides[1]!.poster).toBe("");
    expect(publicHeroVideos(s)).toEqual([]);
  });

  it("shows nothing while the switch is off, however full the slots", () => {
    expect(publicHeroVideos({ enabled: false, slides: [ok, ok] })).toEqual([]);
  });

  it("drops a slide longer than 30 s (owner: up to 30 seconds)", () => {
    const s = normalizeHeroVideos({ enabled: true, slides: [{ ...ok, duration: 45 }, ok] });
    expect(publicHeroVideos(s)).toHaveLength(1);
    expect(settingsProblem(s)).toMatch(/longer than 30/);
    expect(measuredVideoProblem({ width: 1, height: 1, duration: HERO_VIDEO_MAX_SECONDS + 5 })).toMatch(/up to 30/);
    expect(measuredVideoProblem({ width: 1920, height: 1080, duration: 29.9 })).toBeNull();
  });

  it("refuses a slide without its poster, and switching on with nothing to show", () => {
    expect(settingsProblem(normalizeHeroVideos({ enabled: false, slides: [{ ...ok, poster: "" }] }))).toMatch(/poster/);
    expect(settingsProblem(normalizeHeroVideos({ enabled: true, slides: [] }))).toMatch(/at least one/);
    expect(settingsProblem(normalizeHeroVideos({ enabled: true, slides: [ok] }))).toBeNull();
  });

  it("keeps the frame's shape sane", () => {
    expect(heroVideoRatio([ok])).toBeCloseTo(16 / 9, 2);
    expect(heroVideoRatio([{ ...ok, width: 1290, height: 516 }])).toBeCloseTo(2.5, 2);
    expect(heroVideoRatio([{ ...ok, width: 5000, height: 500 }])).toBe(2.5);
    expect(heroVideoRatio([{ ...ok, width: 500, height: 5000 }])).toBe(0.8);
    expect(heroVideoRatio([{ ...ok, width: 0, height: 0 }])).toBeCloseTo(16 / 9, 2);
  });
});

describe("hero videos — what is NOT a video file", () => {
  it.each([
    "https://www.youtube.com/watch?v=abc",
    "https://youtu.be/abc",
    "https://www.tiktok.com/@a/video/1",
    "https://www.instagram.com/reel/abc/",
    "https://vimeo.com/123",
    "https://drive.google.com/file/d/abc/view",
    "https://www.dropbox.com/s/abc/video.mp4?dl=0",
  ])("refuses %s as a page, not a file", (url) => {
    expect(embedOnlyProblem(url)).not.toBeNull();
  });

  it("lets a direct file link through to the server probe", () => {
    expect(embedOnlyProblem("https://media.example.com/hero.mp4")).toBeNull();
    expect(embedOnlyProblem("https://www.dropbox.com/s/abc/video.mp4?raw=1")).toBeNull();
  });

  it("refuses MOV/HEVC and oversize uploads before any bytes move", () => {
    expect(videoFileProblem({ type: "video/quicktime", size: 1, name: "clip.mov" })).toMatch(/MP4/);
    expect(videoFileProblem({ type: "video/mp4", size: 500 * 1024 * 1024, name: "a.mp4" })).toMatch(/over/);
    expect(videoFileProblem({ type: "video/mp4", size: 1024, name: "a.mp4" })).toBeNull();
    // an HEVC file this browser can't decode measures 0×0 — refused with the reason
    expect(measuredVideoProblem({ width: 0, height: 0, duration: 10 })).toMatch(/HEVC/);
  });
});

describe("hero videos — the player's promises, read from its source", () => {
  const src = readFileSync(path.join(ROOT, "features/hero-video/hero-video-show.tsx"), "utf8");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

  it("never asks the HTML to download a video, and never preloads it", () => {
    expect(code).toMatch(/preload="none"/);
    expect(code).not.toMatch(/preload="auto"/);
    expect(code).not.toMatch(/\bautoPlay\b/);
  });

  it("turns on the real ended event, not a timer", () => {
    expect(code).toMatch(/"ended"/);
    // the only repeating timer is the dropped-frame check — never a timer that changes the video
    expect(code.match(/setInterval\(\s*[A-Za-z]+/g)).toEqual(["setInterval(checkQuality"]);
  });

  it("starts muted and plays inline", () => {
    expect(code).toMatch(/\bmuted\b/);
    expect(code).toMatch(/playsInline/);
    expect(code).toMatch(/defaultMuted = true/);
    expect(code).toMatch(/heroVideoStore\.set\(\{ sound: false/); // sound off on every load
  });

  it("teeth: the same checks catch a player that preloads and autoplays", () => {
    const bad = code.replace('preload="none"', 'preload="auto" autoPlay');
    expect(bad).toMatch(/preload="auto"/);
    expect(/\bautoPlay\b/.test(bad)).toBe(true);
  });

  it("gives up the video on a device that drops frames, and never starts one on 2G", () => {
    expect(code).toMatch(/getVideoPlaybackQuality/);
    expect(code).toMatch(/sessionStorage\.setItem\(TIRED_KEY/);
    expect(code).toMatch(/slowNetwork\(\)/);
  });
});

describe("hero videos — nothing over a playing video costs the GPU per frame", () => {
  const css = readFileSync(path.join(ROOT, "app/globals.css"), "utf8");
  const block = (sel: string) => {
    const at = css.indexOf(sel + " {");
    return at === -1 ? "" : css.slice(at, css.indexOf("}", at));
  };

  it("the video hero layer has no mask, and the pills over the video have no blur", () => {
    expect(block(".fz-fx.is-video")).toMatch(/mask-image: none/);
    expect(block(".fz-hv .ai-glass")).toMatch(/backdrop-filter: none/);
  });

  it("the swipe listens passively and leaves vertical scrolling to the page", () => {
    const swipe = readFileSync(path.join(ROOT, "features/hero-video/use-hero-swipe.ts"), "utf8");
    expect(swipe).toMatch(/passive: true/);
    expect(swipe).not.toMatch(/preventDefault/);
    for (const page of ["features/downloads/download-page-core.tsx", "features/downloads/downloads-page.tsx"]) {
      const src = readFileSync(path.join(ROOT, page), "utf8");
      expect(src, page).toMatch(/id="fz-hero-swipe" className="touch-pan-y/);
    }
  });

  it("teeth: a mask on the video layer is caught", () => {
    const bad = ".fz-fx.is-video {\n  -webkit-mask-image: linear-gradient(#000, transparent);\n}";
    const at = bad.indexOf(".fz-fx.is-video {");
    expect(/mask-image: none/.test(bad.slice(at, bad.indexOf("}", at)))).toBe(false);
  });
});
