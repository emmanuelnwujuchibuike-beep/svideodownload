import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { ADS_SITE_PAGES, LEGACY_ADVERTISE_REDIRECTS, analyticsPath, isAdsSiteHost, routeAdsSite } from "./site";

const r = (host: string, p: string, search = "") => routeAdsSite({ host, path: p, search, proto: "https:" });

describe("ad.frenzsave.com routing", () => {
  it("serves every listed page from the internal folder, keeping the query", () => {
    expect(r("ad.frenzsave.com", "/")).toEqual({ kind: "rewrite", to: "/ads-site" });
    expect(r("ad.frenzsave.com", "/pricing", "?utm=x")).toEqual({ kind: "rewrite", to: "/ads-site/pricing?utm=x" });
    expect(r("ad.frenzsave.com", "/pricing/")).toEqual({ kind: "rewrite", to: "/ads-site/pricing" });
    expect(r("ad.frenzsave.com", "/robots.txt")).toEqual({ kind: "rewrite", to: "/ads-site/robots.txt" });
    expect(r("ad.frenzsave.com", "/sitemap.xml")).toEqual({ kind: "rewrite", to: "/ads-site/sitemap.xml" });
    for (const p of ADS_SITE_PAGES) expect(r("ad.frenzsave.com", p.path).kind, p.path).toBe("rewrite");
  });

  it("lets Next's files and the form's API through untouched", () => {
    expect(r("ad.frenzsave.com", "/_next/data/x.json")).toEqual({ kind: "pass" });
    expect(r("ad.frenzsave.com", "/api/ads-site/enquiry")).toEqual({ kind: "pass" });
  });

  it("the Audience page is gone (owner 2026-12-05): off the menu and sitemap, and its old link lands on the overview", () => {
    expect(ADS_SITE_PAGES.map((p) => p.path)).not.toContain("/audience");
    expect(existsSync("app/ads-site/audience")).toBe(false);
    // teeth: without the redirect the old link would bounce to frenzsave.com/audience, a page that does not exist
    expect(r("ad.frenzsave.com", "/audience")).toEqual({ kind: "redirect", to: "https://ad.frenzsave.com/" });
  });

  it("sends every other path on the ad host to the main site — one copy of each page", () => {
    expect(r("ad.frenzsave.com", "/downloads", "?a=1")).toEqual({ kind: "redirect", to: "https://www.frenzsave.com/downloads?a=1" });
    // the internal folder is not a second address for the same pages
    expect(r("ad.frenzsave.com", "/ads-site/pricing")).toEqual({ kind: "redirect", to: "https://www.frenzsave.com/ads-site/pricing" });
    expect(r("ad.localhost:3000", "/feed")).toEqual({ kind: "redirect", to: "https://localhost:3000/feed" });
  });

  it("moves the old /advertise information pages to the ad site permanently — on production and locally only", () => {
    expect(r("frenzsave.com", "/advertise")).toEqual({ kind: "redirect", to: "https://ad.frenzsave.com/" });
    expect(r("www.frenzsave.com", "/advertise/rules")).toEqual({ kind: "redirect", to: "https://ad.frenzsave.com/advertising-guide" });
    expect(r("frenzsave.com", "/advertise/pricing", "?ref=abc")).toEqual({ kind: "redirect", to: "https://ad.frenzsave.com/pricing?ref=abc" });
    expect(r("localhost:3000", "/advertise/video-ads")).toEqual({ kind: "redirect", to: "https://ad.localhost:3000/ad-placements" });
    // a Vercel preview has no ad. twin
    expect(r("frenzsave-git-x.vercel.app", "/advertise")).toEqual({ kind: "pass" });
  });

  it("keeps the signed-in steps on frenzsave.com, where the session cookie is", () => {
    for (const p of ["/advertise/create", "/advertise/payment", "/advertise/campaigns"]) expect(r("frenzsave.com", p), p).toEqual({ kind: "pass" });
  });

  it("the internal folder is never a public address on the main host", () => {
    expect(r("frenzsave.com", "/ads-site/pricing")).toEqual({ kind: "redirect", to: "https://ad.frenzsave.com/pricing" });
    expect(r("frenzsave.com", "/ads-site")).toEqual({ kind: "redirect", to: "https://ad.frenzsave.com/" });
  });

  it("teeth: a host that merely contains 'ad.' is not the ad site", () => {
    expect(isAdsSiteHost("ad.frenzsave.com")).toBe(true);
    expect(isAdsSiteHost("road.frenzsave.com")).toBe(false);
    expect(isAdsSiteHost("frenzsave.com")).toBe(false);
    expect(r("road.example.com", "/pricing")).toEqual({ kind: "pass" });
  });

  it("records the ad site's visits under its own path, so they never count as frenzsave.com's pages", () => {
    expect(analyticsPath("ad.frenzsave.com", "/")).toBe("/ads-site");
    expect(analyticsPath("ad.frenzsave.com", "/pricing")).toBe("/ads-site/pricing");
    expect(analyticsPath("frenzsave.com", "/pricing")).toBe("/pricing");
  });
});

describe("the ad site's pages exist", () => {
  const app = path.join(process.cwd(), "app", "ads-site");
  it("every listed page has a page file, every redirect lands on a listed page", () => {
    for (const p of ADS_SITE_PAGES) {
      const file = path.join(app, p.path === "/" ? "" : p.path, "view.tsx");
      // plain HTML since 2026-12-05: every page is a route that renders its view (lib/subsites/document.ts)
      expect(readFileSync(path.join(app, p.path === "/" ? "" : p.path, "route.ts"), "utf8"), p.path).toContain("subsiteResponse(ADS_DOC");
      expect(statSync(file).isFile(), p.path).toBe(true);
    }
    const listed = new Set(ADS_SITE_PAGES.map((p) => p.path));
    for (const [from, to] of Object.entries(LEGACY_ADVERTISE_REDIRECTS)) expect(listed.has(to), from).toBe(true);
  });

  it("each page has its own title and description, and an absolute canonical through adsPageMetadata", () => {
    const titles = new Set<string>();
    for (const p of ADS_SITE_PAGES) {
      const src = readFileSync(path.join(app, p.path === "/" ? "" : p.path, "view.tsx"), "utf8");
      expect(src, p.path).toMatch(/adsPageMetadata\(\{ path: "[^"]+", title: TITLE, description: DESCRIPTION/);
      const title = /const TITLE = "([^"]+)"/.exec(src)?.[1];
      expect(title, p.path).toBeTruthy();
      expect(titles.has(title!), `duplicate title on ${p.path}`).toBe(false);
      titles.add(title!);
      expect(src, p.path).toMatch(/<JsonLd\s+data=\{pageGraph\(/);
    }
  });

  it("no page reads cookies or headers — they are static, regenerated from the live settings", () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)) : [path.join(d, n)]));
    for (const f of walk(app)) expect(readFileSync(f, "utf8"), f).not.toMatch(/\bcookies\(\)|\bheaders\(\)/);
  });
});
