/**
 * me.frenzsave.com — Frenz Social's public showcase (owner, 2026-12-05).
 *
 * NOTHING MOVES. The owner first asked to move Feed, Explore, Profiles, Friends, Chats and Stories here, then — told it
 * would take installed-app members out of the app on every tap, sign them out (the session cookie is host-only) and
 * split push and offline in two — chose "Public showcase": the social app stays on frenzsave.com exactly as it is, and
 * this site gives search engines what the app cannot (it is app-only, never indexed — lib/auth/app-only-paths.ts):
 * what Frenz Social is, the public trending posts and creators, and a public page per creator. Every tap to watch,
 * follow, chat or post opens the app on frenzsave.com.
 *
 * Member content here (owner chose "Include public content", 2026-12-05): ONLY accounts that are public, not suspended,
 * not admin-hidden, AND have "Search engine indexing" on in their privacy settings (privacy_settings.allow_indexing —
 * "Let Google show your profile"). lib/social-site/data.ts is the one place that rule lives.
 *
 * Pure and edge-safe: the middleware imports it.
 */

import { SUBSITE_ROOT_FILES, type SubsiteRouting } from "@/lib/subsites/route";

import { KEYWORD_HUB, SOCIAL_KEYWORD_SLUGS } from "./keyword-slugs";

export const SOCIAL_SITE_URL = "https://me.frenzsave.com";

/** The internal route folder the `me.` host is rewritten to (app/social-site). Never a public address. */
export const SOCIAL_SITE_PREFIX = "/social-site";

export const MAIN_SITE_URL = "https://www.frenzsave.com";

/** Where each part of Frenz Social lives in the app — every button on this site opens one of these. */
export const SOCIAL_APP = {
  feed: `${MAIN_SITE_URL}/feed`,
  explore: `${MAIN_SITE_URL}/explore`,
  profile: `${MAIN_SITE_URL}/profile`,
  friends: `${MAIN_SITE_URL}/friends`,
  chats: `${MAIN_SITE_URL}/messages`,
  story: `${MAIN_SITE_URL}/create/story`,
  // the app has one page for signing in and creating an account (no /signup — it was a 404, owner 2026-12-05)
  join: `${MAIN_SITE_URL}/login?signup=1`,
} as const;

/** A creator's page on this site: me.frenzsave.com/@handle (relative — the page's own host). */
export const creatorPath = (handle: string) => `/@${handle}`;

/** A profile page is `/@` + a handle in the app's own handle format (lib/social/profile-url.ts HANDLE_RE). */
const CREATOR_PATH = /^\/@[a-z0-9_]{3,20}$/;

/** The handle a `[handle]` segment names — the router hands over `@name`, or `%40name` encoded. */
export function handleFromSegment(segment: string): string | null {
  let s = segment;
  try {
    s = decodeURIComponent(segment);
  } catch {
    return null;
  }
  const m = /^@([a-z0-9_]{3,20})$/.exec(s);
  return m ? m[1]! : null;
}

export const SOCIAL_ROUTING: SubsiteRouting = {
  sub: "me",
  folder: SOCIAL_SITE_PREFIX,
  // the overview, Explore, the keyword pages and their hub (lib/social-site/keywords.ts)
  pages: ["/", "/explore", KEYWORD_HUB, ...SOCIAL_KEYWORD_SLUGS.map((k) => `/${k}`)],
  dynamicPages: CREATOR_PATH,
  files: SUBSITE_ROOT_FILES,
  // no old addresses move: the social app stays on frenzsave.com (owner)
  legacy: {},
};

export const socialUrl = (path: string) => `${SOCIAL_SITE_URL}${path === "/" ? "" : path}`;
