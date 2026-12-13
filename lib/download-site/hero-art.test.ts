import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { DOWNLOAD_KEYWORD_PAGES } from "./keywords";
import { DOWNLOAD_HERO_SCENES, DOWNLOAD_HERO_SUBJECT, downloadHeroScene, splitHeadline } from "./hero-art";
import { DOWNLOAD_SITE_PAGES } from "./site";

/*
  Every download.frenzsave.com page opens on its own rendered room (owner, 2026-12-12). Held here: every page maps to a
  scene, and every scene has its six pictures on disk and in the generated imports — a page can never fall back to
  another page's picture without this failing.
*/
const ROOT = path.resolve(__dirname, "../..");
const IMAGES = readFileSync(path.join(ROOT, "features/download-site/hero-images.ts"), "utf8");
const FILES = ["day-tall", "day-wide", "day-wide2", "night-tall", "night-wide", "night-wide2"];

describe("download.frenzsave.com hero scenes", () => {
  it("every page of the site has a scene", () => {
    for (const p of DOWNLOAD_SITE_PAGES) expect(downloadHeroScene(p), p).not.toBeNull();
    for (const k of DOWNLOAD_KEYWORD_PAGES) expect(downloadHeroScene(k.slug, k.group), k.slug).not.toBeNull();
  });

  it("every scene has its six pictures, imported", () => {
    for (const scene of DOWNLOAD_HERO_SCENES) {
      expect(DOWNLOAD_HERO_SUBJECT[scene], scene).toBeTruthy();
      for (const f of FILES) {
        const file = `${scene}-${f}.webp`;
        expect(existsSync(path.join(ROOT, "features/download-site/heroes", file)), file).toBe(true);
        expect(IMAGES, file).toContain(`./heroes/${file}`);
      }
    }
  });

  it("teeth: an unknown page has no scene, and a missing picture is missing", () => {
    expect(downloadHeroScene("not-a-page")).toBeNull();
    expect(downloadHeroScene("not-a-page", "not-a-group")).toBeNull();
    expect(existsSync(path.join(ROOT, "features/download-site/heroes", "home-day-wide3.webp"))).toBe(false);
  });

  it("platform pages take their platform's scene, keyword pages their group's", () => {
    expect(downloadHeroScene("/")).toBe("home");
    expect(downloadHeroScene("/guides")).toBe("guides");
    expect(downloadHeroScene("/tiktok-video-downloader")).toBe("tiktok");
    expect(downloadHeroScene("download-videos-on-iphone", "device")).toBe("devices");
    expect(downloadHeroScene("save-videos-from-telegram", "use")).toBe("telegram");
  });
});

describe("splitHeadline — emmanuelstudio's two-weight headline", () => {
  it("splits after a comma, before a joining word, or keeps a short one whole", () => {
    expect(splitHeadline("What I make, ready to order")).toEqual({ bold: "What I make,", light: "ready to order" });
    expect(splitHeadline("Download videos, photos and audio from any link")).toEqual({ bold: "Download videos, photos and audio", light: "from any link" });
    expect(splitHeadline("TikTok Downloader Without Watermark")).toEqual({ bold: "TikTok Downloader", light: "Without Watermark" });
    expect(splitHeadline("Guides")).toEqual({ bold: "Guides", light: "" });
  });
});
