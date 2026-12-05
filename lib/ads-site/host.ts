/**
 * The smallest facts about the product subdomains (ad.frenzsave.com, ai.frenzsave.com), for code that ships on EVERY
 * page (the analytics client): is this a subsite host, and which path to record a visit under. Kept apart from the
 * page tables so the whole app pays a few bytes, not the sites' tables — lib/perf/budget.test.ts.
 *
 * The same host pattern is written inline in features/app-shell/deferred-shell.tsx and
 * lib/monetization/ad-free-routes.ts (an import costs more than the pattern); lib/subsites/subsites.test.ts holds
 * all three to the subsite registry.
 */

/** The subsite hosts and the internal folder each is served from. */
const FOLDERS: Readonly<Record<string, string>> = { ad: "/ads-site", ai: "/ai-site", wallpapers: "/wallpapers-site", me: "/social-site", exclusive: "/exclusive-site" };

/** Is this host a product subdomain? `ad.frenzsave.com`, `ai.frenzsave.com`, and `ad.localhost:3000` for a local check. */
export function isSubsiteHost(host: string | null | undefined): boolean {
  return /^(ad|ai|wallpapers|me|exclusive)\./i.test((host ?? "").trim());
}

/** Kept for the ad site's callers. */
export function isAdsSiteHost(host: string | null | undefined): boolean {
  return /^ad\./i.test((host ?? "").trim());
}

/** The analytics path for a page on a subsite: its internal path, so its visits never count as frenzsave.com's pages. */
export function analyticsPath(hostname: string, pathname: string): string {
  /*
    download.frenzsave.com (2026-12-05) is an app-page site, not a plain one — so it is NOT in isSubsiteHost — but its
    visits and downloads are recorded under its own folder too, so the admin can tell them from frenzsave.com's
    (lib/analytics/site-of-path.ts).
  */
  const h = hostname.trim();
  const folder = /^download\./i.test(h) ? "/download-site" : FOLDERS[(/^(ad|ai|wallpapers|me|exclusive)\./i.exec(h)?.[1] ?? "").toLowerCase()];
  return folder ? `${folder}${pathname === "/" ? "" : pathname}` : pathname;
}
