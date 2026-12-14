import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { ADS_HERO_SCENES, ADS_HERO_SUBJECT, adsHeroScene } from "./hero-art";
import { ADS_SITE_PAGES } from "./site";
import { AD_TOPICS, type TopicGroup } from "./topics";

/*
  Every ad.frenzsave.com page opens on its own rendered room (owner, 2026-12-12). Held here: every page maps to a scene,
  and every scene has its three pictures on disk and in the generated imports — a page can never quietly fall back to
  another page's picture without this failing.
*/
const ROOT = path.resolve(__dirname, "../..");
const IMAGES = readFileSync(path.join(ROOT, "features/ads-site/hero-images.ts"), "utf8");
const SIZES = ["tall", "wide", "wide2"];

describe("ad.frenzsave.com hero scenes", () => {
  it("every page of the site has a scene", () => {
    for (const p of ADS_SITE_PAGES) expect(adsHeroScene(p.path), p.path).not.toBeNull();
    for (const t of AD_TOPICS) expect(adsHeroScene(`/${t.slug}`, t.group), t.slug).not.toBeNull();
  });

  it("every scene has its three pictures, imported", () => {
    for (const scene of ADS_HERO_SCENES) {
      expect(ADS_HERO_SUBJECT[scene], scene).toBeTruthy();
      for (const s of SIZES) {
        const file = `${scene}-${s}.webp`;
        expect(existsSync(path.join(ROOT, "features/ads-site/heroes", file)), file).toBe(true);
        expect(IMAGES, file).toContain(`./heroes/${file}`);
      }
    }
  });

  it("teeth: an unknown page or group has no scene, and a missing picture is missing", () => {
    expect(adsHeroScene("/not-a-page")).toBeNull();
    expect(adsHeroScene("/x", "not-a-group" as TopicGroup)).toBeNull();
    expect(existsSync(path.join(ROOT, "features/ads-site/heroes", "home-wide3.webp"))).toBe(false);
  });

  it("main pages take their own scene, keyword pages their group's", () => {
    expect(adsHeroScene("/")).toBe("home");
    expect(adsHeroScene("/ad-placements")).toBe("placements");
    expect(adsHeroScene("/advertising-guide")).toBe("guide");
    expect(adsHeroScene("/anything", "location")).toBe("location");
  });
});
