import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  HERO_IMAGE_SECONDS,
  HERO_SLIDE_KINDS,
  HERO_VIDEO_DEFAULTS,
  HERO_VIDEO_MAX_SECONDS,
  embedOnlyProblem,
  heroSlotLabel,
  heroVideoRatio,
  measuredVideoProblem,
  normalizeHeroVideos,
  publicHeroVideos,
  settingsProblem,
  sourceType,
  videoFileProblem,
} from "./model";
import { HERO_HDR_FILTER, HERO_SCALE_FILTER, buildHeroTranscodeArgs, isHdrTransfer, sniffCodec } from "./transcode-plan";

const ok = { video: "https://cdn.example.com/a.mp4", poster: "https://cdn.example.com/a.webp", width: 1920, height: 1080, duration: 24 };
const ROOT = path.resolve(__dirname, "../..");

describe("hero videos — the config", () => {
  it("ships OFF with four empty slots, so the pages keep their hero until someone fills them", () => {
    expect(HERO_VIDEO_DEFAULTS.enabled).toBe(false);
    expect(HERO_VIDEO_DEFAULTS.slides).toHaveLength(4);
    expect(publicHeroVideos(HERO_VIDEO_DEFAULTS)).toEqual([]);
  });

  it("four slots, two videos and two pictures, in play order (owner, 2026-12-11)", () => {
    expect(HERO_SLIDE_KINDS).toEqual(["video", "image", "video", "image"]);
    expect([0, 1, 2, 3].map(heroSlotLabel)).toEqual(["Video 1", "Picture 1", "Video 2", "Picture 2"]);
  });

  it("a row saved before pictures existed keeps its two videos — as Video 1 and Video 2", () => {
    const s = normalizeHeroVideos({ enabled: true, slides: [ok, { ...ok, video: "https://cdn.example.com/b.mp4" }, ok, ok] });
    expect(s.slides).toHaveLength(4);
    expect(s.slides.map((x) => x.kind)).toEqual(["video", "image", "video", "image"]);
    expect(s.slides[0]!.video).toBe(ok.video);
    expect(s.slides[2]!.video).toBe("https://cdn.example.com/b.mp4");
    expect(publicHeroVideos(s)).toHaveLength(2);
  });

  it("a picture slide shows its image for its own time (default 6 s, kept within 3–15 s) and never carries a video", () => {
    const pic = { kind: "image", video: "https://cdn.example.com/x.mp4", poster: "https://cdn.example.com/p.webp", width: 1080, height: 1920, duration: 0 };
    const s = normalizeHeroVideos({ enabled: true, slides: [{ ...ok, kind: "video" }, pic, { kind: "video" }, { ...pic, duration: 99 }] });
    expect(s.slides[1]).toMatchObject({ kind: "image", video: "", duration: HERO_IMAGE_SECONDS });
    expect(s.slides[3]!.duration).toBe(15);
    expect(publicHeroVideos(s).map((x) => x.kind)).toEqual(["video", "image", "image"]);
    expect(settingsProblem(s)).toBeNull();
  });

  it("🔴 teeth: a picture slot without its image is not shown", () => {
    const s = normalizeHeroVideos({ enabled: true, slides: [{ kind: "video" }, { kind: "image", poster: "" }, { kind: "video" }, { kind: "image" }] });
    expect(publicHeroVideos(s)).toEqual([]);
    expect(settingsProblem(s)).toMatch(/at least one/);
  });

  it("stores only https links — anything else becomes empty", () => {
    const s = normalizeHeroVideos({ enabled: true, slides: [{ ...ok, video: "http://x.com/a.mp4" }, { ...ok, poster: "javascript:alert(1)" }] });
    expect(s.slides[0]!.video).toBe("");
    expect(s.slides[2]!.poster).toBe("");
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

  it("takes an iPhone's MOV (it is converted), refuses a non-video and an oversize original", () => {
    // owner, 2026-12-04: uploading from an iPhone was refused — a MOV is now converted by the worker, never refused
    expect(videoFileProblem({ type: "video/quicktime", size: 150 * 1024 * 1024, name: "IMG_0001.MOV" })).toBeNull();
    expect(videoFileProblem({ type: "", size: 1024, name: "IMG_0001.MOV" })).toBeNull();
    expect(sourceType({ type: "", name: "IMG_0001.MOV" })).toBe("video/quicktime");
    expect(videoFileProblem({ type: "image/png", size: 1024, name: "a.png" })).toMatch(/Pick a video/);
    expect(videoFileProblem({ type: "video/mp4", size: 500 * 1024 * 1024, name: "a.mp4" })).toMatch(/over/);
    expect(videoFileProblem({ type: "video/mp4", size: 1024, name: "a.mp4" })).toBeNull();
    // an HEVC file this browser can't decode measures 0×0 — refused with the reason
    expect(measuredVideoProblem({ width: 0, height: 0, duration: 10 })).toMatch(/HEVC/);
  });
});

describe("hero videos — the player's promises, read from its source", () => {
  const strip = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const frame = strip(readFileSync(path.join(ROOT, "features/hero-video/hero-video-show.tsx"), "utf8"));
  const engine = strip(readFileSync(path.join(ROOT, "features/hero-video/hero-video-engine.ts"), "utf8"));

  it("Video 1 is in the page's own HTML — muted, inline, autoplaying — so it loads first (owner, 2026-12-04)", () => {
    expect(frame).toMatch(/<video[^>]* data-src="[^"]*"[^>]* muted autoplay playsinline[^>]*preload="none"/);
    // 2026-12-13: it starts the moment its poster (the LCP picture) has loaded, or 1.2 s at most — never beside it
    expect(frame).toContain('p.addEventListener("load",go,{once:true})');
    expect(frame).toContain("setTimeout(go,1200)");
    // the cover is drawn first, in the same HTML: never the purple ground
    expect(frame).toMatch(/<img class="fz-hv__v is-poster"/);
    expect(frame).not.toContain("dynamic(");
  });

  it("Reduce Motion, Data Saver, 2G, low memory and a tired device take the file off before it loads", () => {
    for (const k of ["prefers-reduced-motion: reduce", "saveData", '"2g"', "deviceMemory", "frenz:hero-video-tired", 'removeAttribute("src")']) expect(frame).toContain(k);
  });

  it("turns on the real ended event; the only repeating timer is the dropped-frame check", () => {
    expect(engine).toMatch(/"ended"/);
    expect(engine.match(/setInterval\(\s*[A-Za-z]+/g)).toEqual(["setInterval(checkQuality"]);
    expect(engine).toContain("getVideoPlaybackQuality");
  });

  it("starts muted; scrolled away = paused AND muted at once", () => {
    expect(engine).toMatch(/defaultMuted = true/);
    expect(engine).toContain("heroVideoStore.set({ sound: false");
    expect(engine).toContain("ON_SCREEN_RATIO = 0.75");
    expect(engine).toContain("if (was && !onScreen && soundOn)");
  });

  it("leaving keeps the videos and coming back reuses them — no reload, no restart", () => {
    expect(engine).toContain("heroPool.set(key");
    expect(engine).toContain("heroPool.get(key)");
    expect(frame).toContain("heroPool.has(key)");
  });

  it("teeth: an unmuted autoplay is caught", () => {
    const bad = frame.replace(" muted autoplay", " autoplay");
    expect(/<video[^>]* muted autoplay playsinline/.test(bad)).toBe(false);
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

describe("hero videos — the iPhone conversion (worker)", () => {
  const box = (fourcc: string) => new Uint8Array([0, 0, 0, 16, ...Array.from(fourcc, (c) => c.charCodeAt(0)), 0, 0, 0, 0]);

  it("reads the codec from the file's own index: H.264 uploads as it is, HEVC is converted", () => {
    expect(sniffCodec([box("avc1")])).toBe("h264");
    expect(sniffCodec([box("hvc1")])).toBe("hevc");
    expect(sniffCodec([box("hev1")])).toBe("hevc");
    // an HEVC track anywhere wins over an H.264 one (a file is only as playable as its least playable track)
    expect(sniffCodec([box("avc1"), box("hvc1")])).toBe("hevc");
    expect(sniffCodec([new Uint8Array(64)])).toBe("unknown");
  });

  it("makes ONE web copy: H.264 + AAC, index up front, ≤ 30 fps, short edge ≤ 1080, never upscaled", () => {
    const a = buildHeroTranscodeArgs("/tmp/in", "/tmp/out.mp4");
    expect(a).toEqual(expect.arrayContaining(["libx264", "aac", "+faststart", "-fpsmax", "30", "yuv420p"]));
    expect(a[a.indexOf("-vf") + 1]).toBe(HERO_SCALE_FILTER);
    expect(HERO_SCALE_FILTER).toContain("min(1080,iw)");
    expect(HERO_SCALE_FILTER).toContain("min(1080,ih)");
    // only the two paths it was given come from outside — nothing from the upload reaches ffmpeg
    expect(a.filter((x) => x.startsWith("/tmp/"))).toEqual(["/tmp/in", "/tmp/out.mp4"]);
  });

  it("tags the copy BT.709 / TV range, and tone-maps an iPhone's HDR (HLG / PQ) instead of washing it out", () => {
    const sdr = buildHeroTranscodeArgs("/i", "/o.mp4");
    for (const [flag, value] of [["-colorspace", "bt709"], ["-color_primaries", "bt709"], ["-color_trc", "bt709"], ["-color_range", "tv"]]) expect(sdr[sdr.indexOf(flag!) + 1]).toBe(value);
    expect(HERO_SCALE_FILTER).toContain("out_range=tv");
    expect(isHdrTransfer("arib-std-b67")).toBe(true);
    expect(isHdrTransfer("smpte2084")).toBe(true);
    expect(isHdrTransfer("bt709")).toBe(false);
    const hdr = buildHeroTranscodeArgs("/i", "/o.mp4", { hdr: true });
    expect(hdr[hdr.indexOf("-vf") + 1]).toBe(HERO_HDR_FILTER);
    // measured: hable came out far too dark — mobius 0.7 matched the SDR original
    expect(HERO_HDR_FILTER).toContain("tonemap=mobius:param=0.7");
    expect(HERO_HDR_FILTER).not.toContain("hable");
  });

  it("the worker takes ONE job id, never a URL", () => {
    const route = readFileSync(path.join(ROOT, "app/api/internal/hero-videos/transcode/route.ts"), "utf8");
    expect(route).toContain("z.object({ jobId: z.string().uuid() }).strict()");
    const admin = readFileSync(path.join(ROOT, "app/api/admin/hero-videos/convert/route.ts"), "utf8");
    expect(admin).toContain("if (!ourSource(source, backend))");
  });
});

describe("two heroes: the landing + Download page, and the Frenz AI page (owner 2026-12-13)", () => {
  it("each target reads and saves its own settings row", async () => {
    const { heroKeyFor, HERO_TARGETS, HERO_VIDEO_KEY, HERO_VIDEO_KEY_AI } = await import("./model");
    expect(HERO_TARGETS).toEqual(["landing", "ai"]);
    expect(heroKeyFor("landing")).toBe(HERO_VIDEO_KEY);
    expect(heroKeyFor("ai")).toBe(HERO_VIDEO_KEY_AI);
    // teeth: the two keys never collapse into one (that was the shared hero the owner asked to split)
    expect(HERO_VIDEO_KEY_AI).not.toBe(HERO_VIDEO_KEY);
  });

  it("the AI page reads its own hero, the admin saves by target, and a save never deletes the other hero's files", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("features/ai/frenz-ai-welcome.tsx", "utf8")).toContain('getHeroVideos("ai")');
    const route = readFileSync("app/api/admin/hero-videos/route.ts", "utf8");
    expect(route).toContain('target: z.enum(["landing", "ai"]).default("landing")');
    expect(route).toContain("saved = await setHeroVideos(next, target);");
    expect(route).toContain("const kept = new Set([...urls(saved), ...urls(await getHeroVideos(other))]);");
    const admin = readFileSync("app/admin/page.tsx", "utf8");
    expect(admin).toContain('target="ai"');
    expect(admin).toContain('id: "hero-videos-ai"');
  });
});
