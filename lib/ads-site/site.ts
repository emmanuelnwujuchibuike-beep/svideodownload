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

import { routeSubsites, SUBSITE_ROOT_FILES, type SubsiteRoute, type SubsiteRouting } from "@/lib/subsites/route";

import { ADS_SITE_URL } from "./links";
import { AD_TOPIC_SLUGS } from "./topic-slugs";

/** The public address (./links.ts) and the host check (./host.ts) — kept in tiny modules for the every-page importers. */
export { ADS_SITE_URL } from "./links";
export { analyticsPath, isAdsSiteHost } from "./host";

/** The internal route folder the `ad.` host is rewritten to (app/ads-site). Never a public address. */
export const ADS_SITE_PREFIX = "/ads-site";

/** The main site, for links from the ad site back to the signed-in steps. */
export const MAIN_SITE_URL = "https://www.frenzsave.com";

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
  { path: "/offers", label: "Offers", priority: 0.8 },
  { path: "/solutions", label: "Solutions", priority: 0.8 },
  { path: "/advertising-guide", label: "Advertising guide", priority: 0.7 },
  { path: "/apply", label: "Apply", priority: 0.7 },
  { path: "/contact", label: "Contact", priority: 0.5 },
];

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
  // the Audience page was removed (owner, 2026-12-05): a saved or indexed link lands on the overview
  "/audience": "/",
};

/** The ad site's routing table — lib/subsites/route.ts serves every subdomain from one router. */
export const ADS_ROUTING: SubsiteRouting = {
  sub: "ad",
  folder: ADS_SITE_PREFIX,
  // the menu pages and the keyword pages (lib/ads-site/topics.ts)
  pages: [...ADS_SITE_PAGES.map((p) => p.path), ...AD_TOPIC_SLUGS.map((s) => `/${s}`)],
  files: SUBSITE_ROOT_FILES,
  apiPrefix: "/api/ads-site/",
  legacy: LEGACY_ADVERTISE_REDIRECTS,
};

/** The ad site alone through the shared router (its tests read this). */
export function routeAdsSite(input: { host: string; path: string; search: string; proto: string }): SubsiteRoute {
  return routeSubsites([ADS_ROUTING], input);
}

/** The ad site's absolute URL for a page path. */
export const adsUrl = (path: string) => `${ADS_SITE_URL}${path === "/" ? "" : path}`;
