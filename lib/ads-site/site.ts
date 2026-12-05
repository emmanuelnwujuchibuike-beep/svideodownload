/**
 * ad.frenzsave.com — the advertising site (owner, 2026-12-04).
 *
 * Served by THIS app, not a second Vercel project (a second app is a second build on every push, and build minutes are
 * the biggest line on the bill). middleware.ts sends every request for the `ad.` host to the internal `/ads-site/*`
 * routes; the address bar keeps the clean path. Pure and edge-safe: the middleware imports it.
 *
 * The old information pages on frenzsave.com/advertise/* move here with a permanent redirect, so their Google ranking
 * follows them. The signed-in steps (create, payment, my campaigns) stay on frenzsave.com, where the session cookie is.
 */

import { isAdsSiteHost } from "./host";
import { ADS_SITE_URL } from "./links";

/** The public address (./links.ts) and the host check (./host.ts) — kept in tiny modules for the every-page importers. */
export { ADS_SITE_URL } from "./links";
export { analyticsPath, isAdsSiteHost } from "./host";

/** The internal route folder the `ad.` host is rewritten to (app/ads-site). Never a public address. */
export const ADS_SITE_PREFIX = "/ads-site";

/** The main site, for links from the ad site back to the signed-in steps. */
export const MAIN_SITE_URL = "https://frenzsave.com";

export interface AdsSitePage {
  path: string;
  /** the short name in the menu, the footer and breadcrumbs */
  label: string;
  /** sitemap priority */
  priority: number;
}

/** Every public page of the ad site, in menu order. The sitemap, the menu and the middleware all read this list. */
export const ADS_SITE_PAGES: readonly AdsSitePage[] = [
  { path: "/", label: "Overview", priority: 1 },
  { path: "/pricing", label: "Pricing", priority: 0.9 },
  { path: "/ad-placements", label: "Ad placements", priority: 0.9 },
  { path: "/audience", label: "Audience", priority: 0.8 },
  { path: "/offers", label: "Offers", priority: 0.8 },
  { path: "/advertising-guide", label: "Advertising guide", priority: 0.7 },
  { path: "/apply", label: "Apply", priority: 0.7 },
  { path: "/contact", label: "Contact", priority: 0.5 },
];

/** Files the ad site serves at its root, besides its pages. */
const ADS_SITE_FILES = ["/robots.txt", "/sitemap.xml"];

/** The signed-in steps that stay on frenzsave.com (the session cookie is host-only). */
export const SELF_SERVE = {
  create: `${MAIN_SITE_URL}/advertise/create`,
  campaigns: `${MAIN_SITE_URL}/advertise/campaigns`,
} as const;

/** The old frenzsave.com information pages, and the ad-site page each one now lives at. */
export const LEGACY_ADVERTISE_REDIRECTS: Readonly<Record<string, string>> = {
  "/advertise": "/",
  "/advertise/pricing": "/pricing",
  "/advertise/banner-ads": "/ad-placements",
  "/advertise/video-ads": "/ad-placements",
  "/advertise/campaign-guide": "/advertising-guide",
  "/advertise/rules": "/advertising-guide",
};

/** The main site's host for an ad-site host (`ad.frenzsave.com` → `frenzsave.com`, `ad.localhost:3000` → `localhost:3000`). */
export function mainHostOf(adsHost: string): string {
  return adsHost.replace(/^ad\./i, "");
}

/**
 * The hosts that redirect their old /advertise pages to the ad site: production and local only. A Vercel preview
 * (`*.vercel.app`) has no `ad.` twin, so it keeps serving the old pages.
 */
export function redirectsToAdsSite(host: string | null | undefined): boolean {
  const h = (host ?? "").trim().toLowerCase().replace(/:\d+$/, "");
  return h === "frenzsave.com" || h === "www.frenzsave.com" || h === "localhost";
}

/**
 * What the middleware does with one request. Pure, so a test holds every branch.
 *   rewrite  → serve the internal /ads-site page (the address bar keeps `path`)
 *   redirect → a permanent move to `to` (an absolute URL)
 *   pass     → nothing to do here; the normal middleware continues
 */
export type AdsSiteRoute = { kind: "rewrite"; to: string } | { kind: "redirect"; to: string } | { kind: "pass" };

export function routeAdsSite(input: { host: string; path: string; search: string; proto: string }): AdsSiteRoute {
  const { host, search, proto } = input;
  const path = input.path.length > 1 ? input.path.replace(/\/+$/, "") : input.path;
  if (isAdsSiteHost(host)) {
    // Next's own files and the ad site's API answer as they are
    if (path.startsWith("/_next/") || path.startsWith("/api/ads-site/")) return { kind: "pass" };
    if (ADS_SITE_PAGES.some((p) => p.path === path) || ADS_SITE_FILES.includes(path)) {
      return { kind: "rewrite", to: `${ADS_SITE_PREFIX}${path === "/" ? "" : path}${search}` };
    }
    // an old /advertise address typed on the ad host lands on its new page
    const legacy = LEGACY_ADVERTISE_REDIRECTS[path];
    if (legacy) return { kind: "redirect", to: `${proto}//${host}${legacy}${search}` };
    // everything else belongs to the main site: one copy of each page, never two
    return { kind: "redirect", to: `${proto}//${mainHostOf(host)}${input.path}${search}` };
  }
  if (!redirectsToAdsSite(host)) return { kind: "pass" };
  const bare = host.replace(/^www\./i, "");
  const legacy = LEGACY_ADVERTISE_REDIRECTS[path];
  if (legacy) return { kind: "redirect", to: `${proto}//ad.${bare}${legacy}${search}` };
  // the internal folder is never a public address on the main host
  if (path === ADS_SITE_PREFIX || path.startsWith(`${ADS_SITE_PREFIX}/`)) {
    const rest = path.slice(ADS_SITE_PREFIX.length) || "/";
    return { kind: "redirect", to: `${proto}//ad.${bare}${rest}${search}` };
  }
  return { kind: "pass" };
}

/** The ad site's absolute URL for a page path. */
export const adsUrl = (path: string) => `${ADS_SITE_URL}${path === "/" ? "" : path}`;
