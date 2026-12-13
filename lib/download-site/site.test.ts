import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { CATEGORIES } from "@/lib/social/categories";
import { DOWNLOAD_GUIDE_SLUGS } from "@/lib/seo/download-guides";
import { SEO_SLUGS } from "@/lib/seo/seo-pages";
import { SUBSITES } from "@/lib/subsites/registry";
import { routeSubsites } from "@/lib/subsites/route";

import { DOWNLOAD_PAGE_SLUGS, DOWNLOAD_ROUTING, continueOnMainHref, isDownloadHost } from "./site";

/*
  download.frenzsave.com (owner, 2026-12-05): the platform pages and download guides MOVE here (308); frenzsave.com keeps
  its home, its paste box, /downloads and every member page ("download and everything will still work on frenzsave.com
  and frenzsave.com should still be indexed").
*/

const route = (host: string, path: string, search = "") => routeSubsites(SUBSITES, { host, path, search, proto: "https:" });
const src = (f: string) => readFileSync(f, "utf8");

describe("download.frenzsave.com routing", () => {
  it("the slugs written out for the middleware are exactly the platform pages and the download guides", () => {
    const real = [...new Set([...SEO_SLUGS, ...DOWNLOAD_GUIDE_SLUGS])].sort();
    expect([...DOWNLOAD_PAGE_SLUGS].sort()).toEqual(real);
    // teeth: a new guide without its slug here would differ
    expect([...DOWNLOAD_PAGE_SLUGS, "a-new-guide"].sort()).not.toEqual(real);
    // never a category hub (they stay on frenzsave.com)
    for (const c of CATEGORIES) expect(DOWNLOAD_PAGE_SLUGS as readonly string[]).not.toContain(c);
  });

  it("every old frenzsave.com page moves permanently, with its query; frenzsave.com's home and app pages stay", () => {
    expect(route("frenzsave.com", "/tiktok-video-downloader")).toEqual({ kind: "redirect", to: "https://download.frenzsave.com/tiktok-video-downloader" });
    expect(route("frenzsave.com", "/guides", "?x=1")).toEqual({ kind: "redirect", to: "https://download.frenzsave.com/guides?x=1" });
    for (const s of DOWNLOAD_PAGE_SLUGS) expect(route("frenzsave.com", `/${s}`).kind, s).toBe("redirect");
    for (const p of ["/", "/downloads", "/history", "/login", "/blog", "/pricing", `/${CATEGORIES[0]}`]) expect(route("frenzsave.com", p), p).toEqual({ kind: "pass" });
  });

  it("on the subdomain: its pages are app pages, its API answers in place, anything else goes to frenzsave.com", () => {
    expect(route("download.frenzsave.com", "/")).toEqual({ kind: "rewrite", to: "/download-site" });
    expect(route("download.frenzsave.com", "/snapchat-story-downloader")).toEqual({ kind: "rewrite", to: "/download-site/snapchat-story-downloader" });
    expect(route("download.frenzsave.com", "/robots.txt")).toEqual({ kind: "rewrite", to: "/download-site/robots.txt" });
    expect(route("download.frenzsave.com", "/api/platform-status")).toEqual({ kind: "pass" });
    expect(route("download.frenzsave.com", "/history")).toEqual({ kind: "redirect", to: "https://www.frenzsave.com/history" });
    expect(DOWNLOAD_ROUTING.appPages).toBe(true);
    expect(isDownloadHost("download.frenzsave.com")).toBe(true);
    expect(isDownloadHost("frenzsave.com")).toBe(false);
  });

  it("every page it routes to exists", () => {
    for (const f of ["page.tsx", "[downloader]/page.tsx", "guides/page.tsx", "robots.txt/route.ts", "sitemap.xml/route.ts", "layout.tsx"]) {
      expect(existsSync(`app/(download)/download-site/${f}`), f).toBe(true);
    }
    // the moved slot keeps only the category hubs on frenzsave.com
    const main = src("app/(marketing)/[downloader]/page.tsx");
    expect(main).toContain("CATEGORIES.map(");
    expect(main).not.toMatch(/getSeoPage|DownloadBox/);
  });

  it("its shell is its own: the site's ad furniture, never the app's bottom nav (every tab would leave the site)", () => {
    const shell = src("app/(download)/layout.tsx");
    const appNav = /MobileAppNav|MobileNav|ReelsWarmup/;
    expect(shell).toContain("<DeferredAdFurniture />");
    expect(shell).not.toMatch(appNav);
    // teeth: the marketing shell, which these pages left, does carry it
    expect(src("app/(marketing)/layout.tsx")).toMatch(appNav);
    expect(existsSync("app/(marketing)/download-site")).toBe(false);
  });
});

describe("signing in from download.frenzsave.com continues on frenzsave.com", () => {
  it("sign-in comes back to /downloads with the link filled in, and nothing else is passed along", () => {
    const href = new URL(continueOnMainHref("https://www.tiktok.com/@a/video/1?lang=en"));
    expect(href.origin).toBe("https://www.frenzsave.com");
    expect(href.pathname).toBe("/login");
    const next = href.searchParams.get("next")!;
    expect(next.startsWith("/downloads?u=")).toBe(true);
    expect(new URLSearchParams(next.split("?")[1]).get("u")).toBe("https://www.tiktok.com/@a/video/1?lang=en");
    // teeth: anything that is not a web link is dropped
    expect(new URL(continueOnMainHref("javascript:alert(1)")).searchParams.get("next")).toBe("/downloads");
    expect(new URL(continueOnMainHref(null)).searchParams.get("next")).toBe("/downloads");
  });

  it("the app's sign-in prompt hands over to it on this host, and the service worker never installs here", () => {
    expect(src("features/downloads/guest-sign-in-trigger.tsx")).toContain("/^download\\./i.test(window.location.hostname)) return <ContinueOnMainSheet");
    expect(src("features/app-shell/deferred-shell.tsx")).toContain("/^download\\./i.test(window.location.hostname) ? null : <RegisterServiceWorker />");
  });

  it("the worker answers this origin", () => {
    expect(src("lib/downloads/direct-ticket.ts")).toContain('"https://download.frenzsave.com"');
  });
});

describe("download.frenzsave.com is fully crawlable and canonical to itself", () => {
  it("robots opens every page and names its own sitemap", () => {
    const r = src("app/(download)/download-site/robots.txt/route.ts");
    expect(r).toContain('"Allow: /"');
    expect(r).not.toMatch(/Disallow: \/"|Disallow: \/,/);
    expect(r).toContain("/sitemap.xml");
  });

  it("relative canonicals resolve on this host", () => {
    expect(src("app/(download)/download-site/layout.tsx")).toContain("metadataBase: new URL(DOWNLOAD_SITE_URL)");
  });
});

// Since 2026-12-12 every hero is a Blender-rendered white-walled room (features/download-site/studio.tsx, owner:
// emmanuelstudio's heroes) — still no colour block, scrim or white-on-colour text: the picture is the only colour.
describe("download.frenzsave.com heroes carry no colour block (owner, 2026-12-05: \"remove all color hero … professional premium, simple and classic\")", () => {
  const HEROES = ["app/(download)/download-site/page.tsx", "app/(download)/download-site/[downloader]/page.tsx", "features/seo/download-guide-page.tsx", "features/download-site/studio.tsx", "features/download-site/keyword-page.tsx"];
  const COLOURED = /bg-gradient-to-|text-white\b|bg-black\/\d|platform\.accent\b/;

  it("no gradient, scrim or white-on-colour text in any hero", () => {
    for (const f of HEROES) expect(src(f), f).not.toMatch(COLOURED);
  });

  it("teeth: the old purple hero fails", () => {
    expect('<div className="rounded-[2rem] bg-gradient-to-br from-blue-600 via-violet-600 to-purple-600">').toMatch(COLOURED);
  });
});
