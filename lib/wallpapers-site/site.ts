/**
 * wallpapers.frenzsave.com — a search showcase for the wallpaper library (owner, 2026-12-05: "wallpaper shouldn't
 * redirect users out of the app, only for strong google seo").
 *
 * NOTHING MOVES. frenzsave.com/wallpapers stays the gallery for everyone — members, guests and the installed app —
 * with downloads, likes, saves and reels exactly as before, and it is never redirected. This site only gives search
 * engines what a single gallery page cannot: a page per category with real previews and an image sitemap. Every
 * "Download" opens the gallery on frenzsave.com (with the category chosen).
 *
 * Pure and edge-safe: the middleware imports it.
 */

import { SUBSITE_ROOT_FILES, type SubsiteRouting } from "@/lib/subsites/route";

import { KEYWORD_HUB, WALLPAPERS_KEYWORD_SLUGS } from "./keyword-slugs";

export const WALLPAPERS_SITE_URL = "https://wallpapers.frenzsave.com";

/** The internal route folder the `wallpapers.` host is rewritten to (app/wallpapers-site). Never a public address. */
export const WALLPAPERS_SITE_PREFIX = "/wallpapers-site";

export const MAIN_SITE_URL = "https://www.frenzsave.com";

/** The gallery, where every wallpaper is downloaded. */
export const GALLERY_URL = `${MAIN_SITE_URL}/wallpapers`;

/** A category's address segment: "Nature" → "nature", "Sci-Fi Art" → "sci-fi-art". */
export function categorySlug(category: string): string {
  return category
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The gallery opened on one category (features/wallpapers/wallpaper-explore.tsx reads `?category=`). */
export function galleryFor(category: string | null): string {
  return category ? `${GALLERY_URL}?category=${encodeURIComponent(category)}` : GALLERY_URL;
}

/** A category page is one lowercase segment; the page answers 404 for a category the library does not have. */
const CATEGORY_PATH = /^\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const WALLPAPERS_ROUTING: SubsiteRouting = {
  sub: "wallpapers",
  folder: WALLPAPERS_SITE_PREFIX,
  // the home, the keyword pages and their hub (lib/wallpapers-site/keywords.ts); categories match CATEGORY_PATH
  pages: ["/", KEYWORD_HUB, ...WALLPAPERS_KEYWORD_SLUGS.map((k) => `/${k}`)],
  dynamicPages: CATEGORY_PATH,
  files: SUBSITE_ROOT_FILES,
  // no old addresses move: the gallery at frenzsave.com/wallpapers stays where it is (owner)
  legacy: {},
};

export const wallpapersUrl = (path: string) => `${WALLPAPERS_SITE_URL}${path === "/" ? "" : path}`;
