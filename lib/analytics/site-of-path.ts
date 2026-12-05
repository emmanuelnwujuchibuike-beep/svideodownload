/**
 * Which Frenzsave site a recorded page path belongs to (owner, 2026-12-05: "downloads should be differentiated in admin
 * with label of where it come from").
 *
 * The analytics client records a subdomain's visit under its internal folder (lib/ads-site/host.ts analyticsPath):
 * download.frenzsave.com/tiktok-video-downloader is `/download-site/tiktok-video-downloader`, ad.frenzsave.com/pricing is
 * `/ads-site/pricing`. Anything without a folder is frenzsave.com itself.
 */
export type SiteId = "main" | "download" | "ad" | "ai" | "wallpapers" | "me" | "exclusive";

export const SITE_LABELS: Readonly<Record<SiteId, string>> = {
  main: "frenzsave.com",
  download: "download.frenzsave.com",
  ad: "ad.frenzsave.com",
  ai: "ai.frenzsave.com",
  wallpapers: "wallpapers.frenzsave.com",
  me: "me.frenzsave.com",
  exclusive: "exclusive.frenzsave.com",
};

/** The folder each subdomain's visits are recorded under — the same folders as lib/ads-site/host.ts. */
export const SITE_FOLDERS: Readonly<Record<Exclude<SiteId, "main">, string>> = {
  download: "/download-site",
  ad: "/ads-site",
  ai: "/ai-site",
  wallpapers: "/wallpapers-site",
  me: "/social-site",
  exclusive: "/exclusive-site",
};

/** The site of a recorded path; null when there is no path at all (nothing recorded — never guessed). */
export function siteOfPath(path: string | null | undefined): SiteId | null {
  if (typeof path !== "string" || !path.startsWith("/")) return null;
  for (const [id, folder] of Object.entries(SITE_FOLDERS) as [Exclude<SiteId, "main">, string][]) {
    if (path === folder || path.startsWith(`${folder}/`)) return id;
  }
  return "main";
}

/** The page on its own site: `/download-site/tiktok-video-downloader` → `/tiktok-video-downloader`. */
export function pageOnSite(path: string): string {
  const site = siteOfPath(path);
  if (!site || site === "main") return path;
  return path.slice(SITE_FOLDERS[site].length) || "/";
}
