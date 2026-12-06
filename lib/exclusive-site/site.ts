/**
 * exclusive.frenzsave.com — Frenz Exclusive's public site (owner, 2026-12-05: "Earn site, /earn moves").
 *
 * The creator-earning page frenzsave.com/earn and its nine guides move here with a permanent redirect, so their ranking
 * follows. Their words stay in ONE place (lib/seo/earn-guides.ts, rendered from the live fee settings) and this site
 * renders them in its own design. The owner also asked for more on Exclusive itself — what it is, how the exclusive feed
 * shows a locked post, how the blur works and what the design looks like — told with a brand illustration, never a
 * member's post.
 *
 * NOTHING ELSE MOVES. The Exclusive feed, subscriptions, checkout and the creator dashboard stay at frenzsave.com, where
 * the sign-in is; so does /earn/start (the "Start earning" door, a handler that knows who is signed in). Every button
 * here that needs an account leaves for frenzsave.com.
 *
 * Pure and edge-safe: the middleware imports it (the slugs only, held to the guides by lib/exclusive-site/site.test.ts).
 */

import { SUBSITE_ROOT_FILES, type SubsiteRouting } from "@/lib/subsites/route";

import { EXCLUSIVE_KEYWORD_SLUGS, KEYWORD_HUB } from "./keyword-slugs";

export const EXCLUSIVE_SITE_URL = "https://exclusive.frenzsave.com";

/** The internal route folder the `exclusive.` host is rewritten to (app/exclusive-site). Never a public address. */
export const EXCLUSIVE_SITE_PREFIX = "/exclusive-site";

export const MAIN_SITE_URL = "https://www.frenzsave.com";

/** The "Start earning" door: signs a visitor in, then opens their own Exclusive setup. It stays on frenzsave.com. */
export const EARN_START = `${MAIN_SITE_URL}/earn/start`;
/** The exclusive feed in the app — what a member taps to see locked posts. */
export const EXCLUSIVE_FEED = `${MAIN_SITE_URL}/exclusive`;

/**
 * The earning guide slugs — `/earn/<slug>` in lib/seo/earn-guides.ts, `/<slug>` here. Written out (not imported) so the
 * middleware never bundles the guide text; lib/exclusive-site/site.test.ts fails when the two disagree.
 * The affiliate guide is a page only while the affiliate programme is on: its route 404s otherwise.
 */
export const EARN_GUIDE_SLUGS = [
  "how-to-monetize-your-content",
  "earn-from-exclusive-posts",
  "withdraw-to-nigerian-banks",
  "ways-to-earn",
  "start-earning-for-free",
  "exclusive-post-fees-and-withdrawals",
  "exclusive-subscription-pricing",
  "exclusive-affiliate-programme",
  "protect-your-exclusive-content",
] as const;

export interface ExclusiveSitePage {
  path: string;
  label: string;
  priority: number;
}

/** Every page, for the router and the sitemap (the sitemap leaves out a guide that is not live). */
export const EXCLUSIVE_SITE_PAGES: readonly ExclusiveSitePage[] = [
  { path: "/", label: "Overview", priority: 1 },
  ...EARN_GUIDE_SLUGS.map((s) => ({ path: `/${s}`, label: s, priority: 0.7 })),
  { path: KEYWORD_HUB, label: "Guides", priority: 0.6 },
];

/** The old frenzsave.com earning pages and where each one lives now. /earn/start is NOT here: it stays. */
export const LEGACY_EARN_REDIRECTS: Readonly<Record<string, string>> = {
  "/earn": "/",
  ...Object.fromEntries(EARN_GUIDE_SLUGS.map((s) => [`/earn/${s}`, `/${s}`])),
};

export const EXCLUSIVE_ROUTING: SubsiteRouting = {
  sub: "exclusive",
  folder: EXCLUSIVE_SITE_PREFIX,
  // the pages and the keyword pages (lib/exclusive-site/keywords.ts)
  pages: [...EXCLUSIVE_SITE_PAGES.map((p) => p.path), ...EXCLUSIVE_KEYWORD_SLUGS.map((k) => `/${k}`)],
  files: SUBSITE_ROOT_FILES,
  legacy: LEGACY_EARN_REDIRECTS,
};

/** The Exclusive site's absolute URL for one of its paths. */
export const exclusiveUrl = (path: string) => `${EXCLUSIVE_SITE_URL}${path === "/" ? "" : path}`;

/**
 * A link written in the guides, as this site must print it: /earn → its home, another earning guide → its path here,
 * /earn/start or any other frenzsave.com page → the absolute frenzsave.com address, where the session is.
 */
export function exclusiveSiteHref(href: string): string {
  if (/^https?:\/\//.test(href)) return href;
  if (href === "/earn") return "/";
  if (href.startsWith("/earn/")) {
    const slug = href.slice("/earn/".length);
    if ((EARN_GUIDE_SLUGS as readonly string[]).includes(slug)) return `/${slug}`;
  }
  return `${MAIN_SITE_URL}${href}`;
}
