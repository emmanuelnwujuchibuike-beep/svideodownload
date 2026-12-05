import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { AD_TOPIC_SLUGS } from "@/lib/ads-site/topic-slugs";
import { AD_TOPICS, TOPIC_GROUPS } from "@/lib/ads-site/topics";
import { ADS_SITE_PAGES } from "@/lib/ads-site/site";
import { AI_KEYWORD_SLUGS } from "@/lib/ai-site/keyword-slugs";
import { AI_KEYWORD_GROUPS, AI_KEYWORD_PAGES } from "@/lib/ai-site/keywords";
import { DOWNLOAD_KEYWORD_SLUGS } from "@/lib/download-site/keyword-slugs";
import { DOWNLOAD_KEYWORD_GROUPS, DOWNLOAD_KEYWORD_PAGES } from "@/lib/download-site/keywords";
import { DOWNLOAD_PAGE_SLUGS } from "@/lib/download-site/site";
import { EXCLUSIVE_KEYWORD_SLUGS } from "@/lib/exclusive-site/keyword-slugs";
import { EXCLUSIVE_KEYWORD_GROUPS, EXCLUSIVE_KEYWORD_PAGES } from "@/lib/exclusive-site/keywords";
import { SEO_SLUGS } from "@/lib/seo/seo-pages";
import { SOCIAL_KEYWORD_SLUGS } from "@/lib/social-site/keyword-slugs";
import { SOCIAL_KEYWORD_GROUPS, SOCIAL_KEYWORD_PAGES } from "@/lib/social-site/keywords";
import { SUBSITES } from "@/lib/subsites/registry";
import { routeSubsites } from "@/lib/subsites/route";
import { WALLPAPERS_KEYWORD_SLUGS } from "@/lib/wallpapers-site/keyword-slugs";
import { WALLPAPERS_KEYWORD_GROUPS, WALLPAPERS_KEYWORD_PAGES, matchWallpapers } from "@/lib/wallpapers-site/keywords";
import type { Wallpaper } from "@/lib/wallpapers";

import { keywordPageProblems, relatedKeywordPages, type KeywordGroup, type KeywordPage } from "./keyword-pages";

/*
  The subdomain keyword pages (owner, 2026-12-05: "about 60 keywords and pages each", real pages, never doorway clones).
  Every site's pages pass the same quality bar, their middleware slug lists match the source, and they route on their
  own host without taking an address another page already has.
*/

const adGroups: KeywordGroup[] = Object.entries(TOPIC_GROUPS).map(([id, g]) => ({ id, ...g }));

const SITES: { name: string; host: string; pages: readonly KeywordPage[]; groups: readonly KeywordGroup[]; slugs: readonly string[]; src: string }[] = [
  { name: "ad", host: "ad.frenzsave.com", pages: AD_TOPICS, groups: adGroups, slugs: AD_TOPIC_SLUGS, src: "" },
  { name: "ai", host: "ai.frenzsave.com", pages: AI_KEYWORD_PAGES, groups: AI_KEYWORD_GROUPS, slugs: AI_KEYWORD_SLUGS, src: "lib/ai-site/keywords.ts" },
  { name: "wallpapers", host: "wallpapers.frenzsave.com", pages: WALLPAPERS_KEYWORD_PAGES, groups: WALLPAPERS_KEYWORD_GROUPS, slugs: WALLPAPERS_KEYWORD_SLUGS, src: "lib/wallpapers-site/keywords.ts" },
  { name: "social", host: "me.frenzsave.com", pages: SOCIAL_KEYWORD_PAGES, groups: SOCIAL_KEYWORD_GROUPS, slugs: SOCIAL_KEYWORD_SLUGS, src: "lib/social-site/keywords.ts" },
  { name: "exclusive", host: "exclusive.frenzsave.com", pages: EXCLUSIVE_KEYWORD_PAGES, groups: EXCLUSIVE_KEYWORD_GROUPS, slugs: EXCLUSIVE_KEYWORD_SLUGS, src: "lib/exclusive-site/keywords.ts" },
  { name: "download", host: "download.frenzsave.com", pages: DOWNLOAD_KEYWORD_PAGES, groups: DOWNLOAD_KEYWORD_GROUPS, slugs: DOWNLOAD_KEYWORD_SLUGS, src: "lib/download-site/keywords.ts" },
];

const route = (host: string, path: string) => routeSubsites(SUBSITES, { host, path, search: "", proto: "https:" });

describe("subdomain keyword pages", () => {
  for (const s of SITES) {
    it(`${s.name}: every page is distinct, well-formed and on its keyword`, () => {
      expect(keywordPageProblems(s.pages, s.groups)).toEqual([]);
      expect(s.pages.length).toBeGreaterThanOrEqual(30);
    });

    it(`${s.name}: the middleware's slug list is exactly the pages' slugs`, () => {
      expect([...s.slugs]).toEqual(s.pages.map((p) => p.slug));
    });

    it(`${s.name}: every page routes on its own host and links onward`, () => {
      for (const p of s.pages) {
        expect(route(s.host, `/${p.slug}`).kind, p.slug).toBe("rewrite");
        if (s.name !== "ad") expect(relatedKeywordPages(s.pages, p).length, p.slug).toBeGreaterThan(0);
      }
    });
  }

  it("the generated slug files are current (scripts/gen-keyword-slugs.mjs)", () => {
    for (const s of SITES.filter((x) => x.src)) {
      const fromSource = [...readFileSync(s.src, "utf8").matchAll(/^\s+slug: "([a-z0-9-]+)",$/gm)].map((m) => m[1]);
      expect(fromSource, s.src).toEqual([...s.slugs]);
    }
  });

  it("no keyword page takes an address another page already has", () => {
    const download = new Set<string>([...DOWNLOAD_PAGE_SLUGS, ...SEO_SLUGS]);
    for (const k of DOWNLOAD_KEYWORD_SLUGS) expect(download.has(k), k).toBe(false);
    const ads = new Set(ADS_SITE_PAGES.map((p) => p.path.slice(1)));
    for (const k of AD_TOPIC_SLUGS) expect(ads.has(k), k).toBe(false);
  });

  it("teeth: the quality bar catches a copied page, an off-keyword title and a bad description", () => {
    const a = DOWNLOAD_KEYWORD_PAGES[0]!;
    const copy = { ...a, slug: "a-copy" };
    expect(keywordPageProblems([a, copy], DOWNLOAD_KEYWORD_GROUPS).join(" ")).toMatch(/same keyword/);
    const off = { ...a, title: "Something else entirely", h1: "Nothing related" };
    expect(keywordPageProblems([off], DOWNLOAD_KEYWORD_GROUPS).join(" ")).toMatch(/not in title or heading/);
    const short = { ...a, description: "Too short." };
    expect(keywordPageProblems([short], DOWNLOAD_KEYWORD_GROUPS).join(" ")).toMatch(/description/);
    expect(keywordPageProblems([{ ...a, group: "nope" }], DOWNLOAD_KEYWORD_GROUPS).join(" ")).toMatch(/unknown group/);
  });

  it("the download pages never claim YouTube support or a watermark-free file from other platforms", () => {
    const text = JSON.stringify(DOWNLOAD_KEYWORD_PAGES);
    expect(text).not.toMatch(/youtube/i);
    expect(text).not.toMatch(/remove (any|every) watermark/i);
  });
});

describe("matchWallpapers", () => {
  const w = (name: string, category: string, width: number | null, height: number | null) => ({ name, category, width, height }) as unknown as Wallpaper;
  const items = [w("Night city", "City", 1170, 2532), w("Forest", "Nature", 3840, 2160), w("Blue tile", "Abstract", 1000, 1000), w("Unknown", "Nature", null, null)];

  it("matches by category, words, shape and measured size", () => {
    expect(matchWallpapers(items, { categories: ["nature"] }).map((x) => x.name)).toEqual(["Forest", "Unknown"]);
    expect(matchWallpapers(items, { words: ["tile"] }).map((x) => x.name)).toEqual(["Blue tile"]);
    expect(matchWallpapers(items, { shape: "phone" }).map((x) => x.name)).toEqual(["Night city"]);
    expect(matchWallpapers(items, { shape: "desktop" }).map((x) => x.name)).toEqual(["Forest"]);
    expect(matchWallpapers(items, { shape: "square" }).map((x) => x.name)).toEqual(["Blue tile"]);
    expect(matchWallpapers(items, { minEdge: 3840 }).map((x) => x.name)).toEqual(["Forest"]);
  });

  it("an unmeasured wallpaper never counts as a shape or a size", () => {
    expect(matchWallpapers(items, { categories: ["nature"], minEdge: 1 }).map((x) => x.name)).toEqual(["Forest"]);
  });

  it("every wallpaper page's match names only real categories when it names any", () => {
    const real = ["community", "abstract", "nature", "cars", "dark", "city", "gradient", "minimal", "texture"];
    for (const p of WALLPAPERS_KEYWORD_PAGES) for (const c of p.match.categories ?? []) expect(real, `${p.slug}: ${c}`).toContain(c);
  });
});
