/**
 * download.frenzsave.com — the downloader on its own (owner, 2026-12-05: "do same for the download features alone, well
 * explained, with a paste box that lets anonymous users download too but with the limit to sign in").
 *
 * WHAT MOVES (owner chose "Move them"): the platform downloader pages (frenzsave.com/tiktok-downloader …) and the
 * download guides, with /guides, 308 here so their ranking follows. One copy of each page, never two.
 *
 * WHAT STAYS (owner, 2026-12-05: "download and everything will still work on frenzsave.com and frenzsave.com should
 * still be indexed"): frenzsave.com's home with its paste box, /downloads, History and every member page. frenzsave.com
 * keeps its own sitemap for everything else.
 *
 * NOT A PLAIN-HTML SITE. Unlike ad., ai., wallpapers., me. and exclusive., these pages run the app's real paste box
 * (features/downloads/download-box.tsx), so they are app pages with the app's stylesheet and runtime (`appPages`). The
 * browser calls the worker directly, which allows this origin (lib/downloads/direct-ticket.ts).
 *
 * SIGN-IN (owner chose "Continue on frenzsave.com"): the session cookie stays host-only. A guest's first download needs
 * no account; at the limit, "Sign in" opens frenzsave.com/login and comes back to /downloads with the link filled in.
 *
 * Pure and edge-safe: the middleware imports it. The slugs are written out so the middleware never bundles the page
 * content; lib/download-site/site.test.ts fails when they disagree with lib/seo.
 */

import { DOWNLOAD_KEYWORD_SLUGS } from "@/lib/download-site/keyword-slugs";
import { SUBSITE_ROOT_FILES, type SubsiteRouting } from "@/lib/subsites/route";

export const DOWNLOAD_SITE_URL = "https://download.frenzsave.com";

/** The internal route folder the `download.` host is rewritten to (app/(download)/download-site). Never a public address. */
export const DOWNLOAD_SITE_PREFIX = "/download-site";

export const MAIN_SITE_URL = "https://www.frenzsave.com";

/** Every downloader page and download guide that lives here (config/seoPages.ts primaries + lib/seo/download-guides). */
export const DOWNLOAD_PAGE_SLUGS = [
  // the platform pages (config/seoPages.ts primaries)
  "tiktok-video-downloader",
  "instagram-reels-downloader",
  "twitter-video-downloader",
  "facebook-video-downloader",
  "pinterest-video-downloader",
  "snapchat-story-downloader",
  "reddit-video-downloader",
  "vimeo-video-downloader",
  "linkedin-video-downloader",
  "threads-video-downloader",
  "telegram-video-downloader",
  // the download guides that are not a platform page's URL (lib/seo/download-guides)
  "save-snapchat-stories",
  "save-snapchat-spotlight",
  "tiktok-downloader-no-watermark",
  "download-multiple-tiktok-videos",
  "save-tiktok-photos",
  "save-instagram-stories",
  "facebook-reels-downloader",
  "youtube-shorts-downloader",
  "clip-gta-5-gameplay",
  "record-screen-video-and-audio",
  "save-videos-for-clipping",
] as const;

/** The pages of this site (the router; the sitemap lists the ones that render). */
export const DOWNLOAD_SITE_PAGES: readonly string[] = ["/", "/guides", ...DOWNLOAD_PAGE_SLUGS.map((s) => `/${s}`)];

/** The old frenzsave.com addresses and where each one lives now (same path). frenzsave.com/ itself never moves. */
export const LEGACY_DOWNLOAD_REDIRECTS: Readonly<Record<string, string>> = Object.fromEntries(
  DOWNLOAD_SITE_PAGES.filter((p) => p !== "/").map((p) => [p, p]),
);

export const DOWNLOAD_ROUTING: SubsiteRouting = {
  sub: "download",
  folder: DOWNLOAD_SITE_PREFIX,
  // the keyword pages (lib/download-site/keywords.ts) are new here, so they have no old frenzsave.com address to move
  pages: [...DOWNLOAD_SITE_PAGES, ...DOWNLOAD_KEYWORD_SLUGS.map((s) => `/${s}`)],
  files: SUBSITE_ROOT_FILES,
  // the paste box's own calls (platform status, the multi-link batch …) answer on this host
  apiPrefix: "/api/",
  legacy: LEGACY_DOWNLOAD_REDIRECTS,
  appPages: true,
};

export const downloadUrl = (path: string) => `${DOWNLOAD_SITE_URL}${path === "/" ? "" : path}`;

/** Is this page being shown on download.frenzsave.com (or download.localhost for a local check)? */
export const isDownloadHost = (hostname: string) => /^download\./i.test(hostname.trim());

/**
 * Where "Sign in to keep downloading" goes from this site: frenzsave.com's sign-in, then /downloads with the guest's
 * link filled in (features/downloads/download-box.tsx reads `?u=` and fetches it), so the download carries on there.
 */
export function continueOnMainHref(link?: string | null): string {
  const clean = link && /^https?:\/\//i.test(link.trim()) && link.trim().length <= 2048 ? link.trim() : null;
  const next = clean ? `/downloads?u=${encodeURIComponent(clean)}` : "/downloads";
  return `${MAIN_SITE_URL}/login?next=${encodeURIComponent(next)}`;
}
