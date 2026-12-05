import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { PLATFORMS } from "@/lib/platforms";
import { REMOVED_SEO_PAGES } from "@/lib/seo/removed-seo-pages";

import { DOWNLOAD_GUIDES, HOMEPAGE_GUIDE_SLUGS, getDownloadGuide } from "./index";
import { downloadGuideJsonLd } from "./json-ld";
import type { DownloadGuide } from "./types";

/*
  The SEO download guides (owner's SEO brief, 2026-11-28). Every rule of the brief that a test can see: lengths,
  uniqueness, structure, honest claims, no near-duplicate copy, and that every page is linked and listed.
*/
const SLUGS = [
  "save-snapchat-stories",
  "save-snapchat-spotlight",
  "tiktok-downloader-no-watermark",
  "download-multiple-tiktok-videos",
  "save-tiktok-photos",
  "save-instagram-stories",
  "instagram-reels-downloader",
  "youtube-shorts-downloader",
  "twitter-video-downloader",
  "facebook-reels-downloader",
  "pinterest-video-downloader",
  "telegram-video-downloader",
  "clip-gta-5-gameplay",
  "record-screen-video-and-audio",
  "save-videos-for-clipping",
];

const text = (g: DownloadGuide) =>
  [
    g.h1,
    g.sub,
    ...g.intro,
    g.whyNot.lead,
    ...g.whyNot.points.flatMap((p) => [p.title, p.body]),
    ...g.steps.flatMap((s) => [s.title, s.body]),
    ...g.sections.flatMap((s) => [s.h2, ...s.paragraphs]),
    ...g.features.flatMap((f) => [f.title, f.body]),
    ...g.faqs.flatMap((f) => [f.q, f.a]),
  ].join(" ");
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(Boolean);
const shingles = (s: string, n = 6) => {
  const w = words(s);
  const out = new Set<string>();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(" "));
  return out;
};

describe("the download guides", () => {
  it("every page the brief asked for exists, once", () => {
    expect(DOWNLOAD_GUIDES.map((g) => g.slug).sort()).toEqual([...SLUGS].sort());
  });

  it("titles < 60, descriptions < 155, one H1 each — all unique", () => {
    for (const g of DOWNLOAD_GUIDES) {
      expect(g.title.length, g.slug).toBeLessThanOrEqual(60);
      expect(g.description.length, g.slug).toBeLessThanOrEqual(155);
      expect(g.h1.length, g.slug).toBeGreaterThan(10);
    }
    for (const k of ["title", "description", "h1", "sub", "name"] as const) {
      expect(new Set(DOWNLOAD_GUIDES.map((g) => g[k])).size, k).toBe(DOWNLOAD_GUIDES.length);
    }
  });

  it("the Snapchat page uses the brief's exact title, description, H1 and opening line", () => {
    const g = getDownloadGuide("save-snapchat-stories")!;
    expect(g.title).toBe("How to Save Snapchat Stories Without Screen Recording");
    expect(g.description).toBe("Still screenshotting or screen recording Snapchat stories? Save Stories and Spotlight in HD, no watermark, in seconds with Frenzsave.");
    expect(g.h1).toBe("Save Snapchat Stories & Spotlight Without Screen Recording");
    expect(g.intro[0]).toBe("Still screenshotting or screen recording Snapchat stories? Here's how to save them in full quality with Frenzsave.");
    const n = words(text(g)).length;
    expect(n).toBeGreaterThanOrEqual(800);
    expect(n).toBeLessThanOrEqual(1200);
  });

  it("the template's structure: 3 steps with alt text, 5–6 FAQs, 3–5 related guides that exist, a why-not section", () => {
    for (const g of DOWNLOAD_GUIDES) {
      expect(g.steps, g.slug).toHaveLength(3);
      for (const s of g.steps) expect(s.imageAlt.length, g.slug).toBeGreaterThan(20);
      expect(g.faqs.length, g.slug).toBeGreaterThanOrEqual(5);
      expect(g.faqs.length, g.slug).toBeLessThanOrEqual(6);
      expect(g.related.length, g.slug).toBeGreaterThanOrEqual(3);
      expect(g.related.length, g.slug).toBeLessThanOrEqual(5);
      for (const r of g.related) {
        expect(getDownloadGuide(r), `${g.slug} → ${r}`).toBeDefined();
        expect(r).not.toBe(g.slug);
      }
      expect(g.whyNot.points.length, g.slug).toBeGreaterThanOrEqual(4);
    }
  });

  it("real, substantial copy on every page (650+ words of body copy; the Snapchat page 800–1,200)", () => {
    for (const g of DOWNLOAD_GUIDES) expect(words(text(g)).length, g.slug).toBeGreaterThanOrEqual(650);
  });

  it("no two pages share their copy (Google treats near-duplicates as low quality)", () => {
    const sets = DOWNLOAD_GUIDES.map((g) => ({ slug: g.slug, s: shingles(text(g)) }));
    for (let i = 0; i < sets.length; i++) {
      for (let j = i + 1; j < sets.length; j++) {
        const a = sets[i]!;
        const b = sets[j]!;
        let shared = 0;
        for (const x of a.s) if (b.s.has(x)) shared++;
        const jaccard = shared / (a.s.size + b.s.size - shared);
        expect(jaccard, `${a.slug} vs ${b.slug}`).toBeLessThan(0.08);
      }
    }
  });

  it("honest claims: no private content, no 'without them knowing', no YouTube download, watermark only where real", () => {
    for (const g of DOWNLOAD_GUIDES) {
      const t = text(g).toLowerCase();
      expect(t, g.slug).not.toContain("without them knowing");
      expect(t, g.slug).not.toMatch(/save (any )?private (stories|videos|accounts)/);
      // a platform that does not strip a watermark may only say Frenzsave ADDS none
      if (g.kind === "tool" && g.platform && g.platform !== "snapchat" && !PLATFORMS[g.platform].watermarkFree) {
        const f = g.features.find((x) => x.id === "no-watermark");
        if (f) expect(f.body, g.slug).toMatch(/never/i);
      }
    }
    // the three how-to pages never claim the job they describe
    expect(text(getDownloadGuide("youtube-shorts-downloader")!)).toContain("Frenzsave does not download from YouTube");
    expect(text(getDownloadGuide("clip-gta-5-gameplay")!)).toContain("Frenzsave is not a game recorder");
    expect(text(getDownloadGuide("record-screen-video-and-audio")!)).toContain("Frenzsave itself doesn't record screens");
    for (const s of ["youtube-shorts-downloader", "clip-gta-5-gameplay", "record-screen-video-and-audio"]) expect(getDownloadGuide(s)!.kind).toBe("howto");
  });

  it("no guide is shadowed by an old redirect", () => {
    const redirected = new Set(REMOVED_SEO_PAGES.map((r) => r.from));
    for (const g of DOWNLOAD_GUIDES) expect(redirected.has(g.slug), g.slug).toBe(false);
  });

  it("valid structured data, with as many FAQ answers as the page shows", () => {
    for (const g of DOWNLOAD_GUIDES) {
      const ld = JSON.parse(JSON.stringify(downloadGuideJsonLd(g))) as { "@type": string; mainEntity?: unknown[]; itemListElement?: unknown[] }[];
      const types = ld.map((x) => x["@type"]);
      expect(types, g.slug).toEqual(expect.arrayContaining(["BreadcrumbList", "FAQPage", "HowTo"]));
      expect(ld.find((x) => x["@type"] === "FAQPage")!.mainEntity, g.slug).toHaveLength(g.faqs.length);
      expect(types.includes("SoftwareApplication"), g.slug).toBe(g.kind === "tool");
    }
  });

  it("every guide is linked and listed: sitemap, footer, the hub, the route; the homepage links the four key ones", () => {
    // on download.frenzsave.com since 2026-12-05 (lib/download-site/site.ts): its own sitemap, hub, route and footer
    expect(readFileSync("app/(download)/download-site/sitemap.xml/route.ts", "utf8")).toContain("for (const slug of DOWNLOAD_PAGE_SLUGS)");
    expect(readFileSync("features/download-site/chrome.tsx", "utf8")).toContain("DOWNLOAD_GUIDES.filter(");
    expect(readFileSync("app/(download)/download-site/guides/page.tsx", "utf8")).toContain("DOWNLOAD_GUIDES.filter(grp.match)");
    const route = readFileSync("app/(download)/download-site/[downloader]/page.tsx", "utf8");
    expect(route).toContain("new Set([...DOWNLOAD_GUIDE_SLUGS, ...SEO_SLUGS, ...DOWNLOAD_KEYWORD_SLUGS])");
    expect(route.indexOf("if (guide) return downloadGuideMetadata(guide);")).toBeGreaterThan(0);
    // and frenzsave.com still links every one, straight to its new address
    expect(readFileSync("components/layout/site-footer.tsx", "utf8")).toContain("{DOWNLOAD_GUIDES.map((g) => (");
    expect(HOMEPAGE_GUIDE_SLUGS).toEqual(["save-snapchat-stories", "tiktok-downloader-no-watermark", "download-multiple-tiktok-videos", "clip-gta-5-gameplay"]);
    expect(readFileSync("app/(marketing)/page.tsx", "utf8")).toContain("{HOMEPAGE_GUIDE_SLUGS.map((slug) => {");
    expect(readFileSync("components/layout/site-header.tsx", "utf8")).toContain('{ href: "https://download.frenzsave.com/guides", labelKey: "nav.guides" },');
  });
});
