/**
 * The two smallest facts about ad.frenzsave.com, for code that ships on EVERY page (the deferred shell, the analytics
 * client): is this the ad host, and which path to record a visit under. Kept apart from ./site.ts (the page list and
 * the routing table) so the whole app pays a few bytes, not the ad site's tables — lib/perf/budget.test.ts.
 */

/** Is this host the ad site? `ad.frenzsave.com`, and `ad.localhost:3000` for a local check. */
export function isAdsSiteHost(host: string | null | undefined): boolean {
  return /^ad\./i.test((host ?? "").trim());
}

/** The analytics path for a page on the ad site: its internal path, so its visits never count as frenzsave.com's pages. */
export function analyticsPath(hostname: string, pathname: string): string {
  return isAdsSiteHost(hostname) ? `/ads-site${pathname === "/" ? "" : pathname}` : pathname;
}
