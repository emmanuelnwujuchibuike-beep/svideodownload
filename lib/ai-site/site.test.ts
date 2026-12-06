import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { analyticsPath } from "@/lib/ads-site/host";
import { guidesIn, guideSlug } from "@/lib/seo/guides";
import { SUBSITES } from "@/lib/subsites/registry";
import { routeSubsites } from "@/lib/subsites/route";

import { AI_GUIDE_SLUGS, AI_SITE_PAGES, LEGACY_FRENZ_AI_REDIRECTS, aiSiteHref } from "./site";

const r = (host: string, p: string, search = "") => routeSubsites(SUBSITES, { host, path: p, search, proto: "https:" });

describe("ai.frenzsave.com", () => {
  it("its explainer slugs are exactly the Frenz AI guides (teeth: a guide added or renamed without it fails)", () => {
    const fromGuides = guidesIn("frenz-ai").map((g) => guideSlug(g)!).sort();
    expect([...AI_GUIDE_SLUGS].sort()).toEqual(fromGuides);
    expect([...AI_GUIDE_SLUGS, "made-up"].sort()).not.toEqual(fromGuides);
  });

  it("serves its pages from the internal folder", () => {
    expect(r("ai.frenzsave.com", "/")).toEqual({ kind: "rewrite", to: "/ai-site" });
    expect(r("ai.frenzsave.com", "/lip-sync")).toEqual({ kind: "rewrite", to: "/ai-site/lip-sync" });
    expect(r("ai.frenzsave.com", "/pricing", "?a=1")).toEqual({ kind: "rewrite", to: "/ai-site/pricing?a=1" });
    expect(r("ai.frenzsave.com", "/sitemap.xml")).toEqual({ kind: "rewrite", to: "/ai-site/sitemap.xml" });
    for (const p of AI_SITE_PAGES) expect(r("ai.frenzsave.com", p.path).kind, p.path).toBe("rewrite");
  });

  it("the tools and every other page stay on frenzsave.com, where the sign-in is", () => {
    expect(r("ai.frenzsave.com", "/ai/text-to-video")).toEqual({ kind: "redirect", to: "https://www.frenzsave.com/ai/text-to-video" });
    expect(r("ai.frenzsave.com", "/apply")).toEqual({ kind: "redirect", to: "https://www.frenzsave.com/apply" });
    for (const p of ["/ai", "/ai/text-to-video", "/studio/ai", "/ai/usage"]) expect(r("frenzsave.com", p), p).toEqual({ kind: "pass" });
  });

  it("the old /frenz-ai explainers move permanently, query kept", () => {
    expect(r("frenzsave.com", "/frenz-ai")).toEqual({ kind: "redirect", to: "https://ai.frenzsave.com/" });
    expect(r("frenzsave.com", "/frenz-ai/kling-ai", "?ref=x")).toEqual({ kind: "redirect", to: "https://ai.frenzsave.com/kling-ai?ref=x" });
    expect(r("www.frenzsave.com", "/frenz-ai/text-to-speech/")).toEqual({ kind: "redirect", to: "https://ai.frenzsave.com/text-to-speech" });
    expect(r("ai.frenzsave.com", "/frenz-ai/lip-sync")).toEqual({ kind: "redirect", to: "https://ai.frenzsave.com/lip-sync" });
    expect(Object.keys(LEGACY_FRENZ_AI_REDIRECTS)).toHaveLength(AI_GUIDE_SLUGS.length + 1);
    // the internal folder is never a public address
    expect(r("frenzsave.com", "/ai-site/pricing")).toEqual({ kind: "redirect", to: "https://ai.frenzsave.com/pricing" });
  });

  it("teeth: the two subdomains never answer for each other", () => {
    expect(r("ad.frenzsave.com", "/lip-sync")).toEqual({ kind: "redirect", to: "https://www.frenzsave.com/lip-sync" });
    expect(r("ai.frenzsave.com", "/ad-placements")).toEqual({ kind: "redirect", to: "https://www.frenzsave.com/ad-placements" });
    expect(r("ad.frenzsave.com", "/pricing")).toEqual({ kind: "rewrite", to: "/ads-site/pricing" });
    expect(r("ai.frenzsave.com", "/pricing")).toEqual({ kind: "rewrite", to: "/ai-site/pricing" });
    expect(r("frenzsave-git-x.vercel.app", "/frenz-ai")).toEqual({ kind: "pass" });
  });

  it("a guide's links: explainers stay on the site, tools leave for frenzsave.com", () => {
    expect(aiSiteHref("/frenz-ai/lip-sync")).toBe("/lip-sync");
    expect(aiSiteHref("/frenz-ai")).toBe("/");
    expect(aiSiteHref("/ai/image-to-video")).toBe("https://www.frenzsave.com/ai/image-to-video");
    expect(aiSiteHref("/earn")).toBe("https://www.frenzsave.com/earn");
    expect(aiSiteHref("https://example.com/x")).toBe("https://example.com/x");
  });

  it("its visits are recorded under its own path", () => {
    expect(analyticsPath("ai.frenzsave.com", "/lip-sync")).toBe("/ai-site/lip-sync");
    expect(analyticsPath("ai.frenzsave.com", "/")).toBe("/ai-site");
  });

  it("every page file exists, and each route reads no cookie or header", () => {
    const app = path.join(process.cwd(), "app", "ai-site");
    for (const f of ["route.ts", "view.tsx", "[slug]/route.ts", "[slug]/view.tsx", "pricing/route.ts", "pricing/view.tsx", "robots.txt/route.ts", "sitemap.xml/route.ts"]) {
      expect(statSync(path.join(app, f)).isFile(), f).toBe(true);
      expect(readFileSync(path.join(app, f), "utf8"), f).not.toMatch(/\bcookies\(\)|\bheaders\(\)/);
    }
  });
});
