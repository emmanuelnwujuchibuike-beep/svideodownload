/**
 * The product subdomains — ad.frenzsave.com, ai.frenzsave.com, and the ones that follow — served by THIS app (owner,
 * 2026-12-04: one app, one build; a second Vercel project doubles the build minutes). Each is a folder under app/
 * that its host is rewritten to; its old frenzsave.com addresses move to it with a permanent redirect.
 *
 * Pure and edge-safe: middleware.ts imports it, and a test holds every branch. One table per site (lib/<site>/site.ts),
 * one router for all of them.
 */

export interface SubsiteRouting {
  /** the host's first label: `ad` for ad.frenzsave.com */
  sub: string;
  /** the internal route folder the host is rewritten to (`/ads-site`) — never a public address */
  folder: string;
  /** every public page path on the subdomain (`/`, `/pricing` …) */
  pages: readonly string[];
  /** pages named by live data (a wallpaper category): any path matching this is served, and its page 404s itself when unknown */
  dynamicPages?: RegExp;
  /** files served at its root besides the pages */
  files: readonly string[];
  /** an API prefix the subdomain's own forms post to, answered as it is */
  apiPrefix?: string;
  /** the old frenzsave.com paths and the subdomain page each one now lives at */
  legacy: Readonly<Record<string, string>>;
  /**
   * Its pages are APP pages (the app's stylesheet, runtime and app shell — download.frenzsave.com's paste box), not the
   * plain-HTML route handlers of lib/subsites/document.ts. Such a site is left out of the plain-site host patterns
   * (no-shell, ad-free) and the subsite CSS roots.
   */
  appPages?: boolean;
}

export type SubsiteRoute = { kind: "rewrite"; to: string } | { kind: "redirect"; to: string } | { kind: "pass" };

const ROOT_FILES = ["/robots.txt", "/sitemap.xml"] as const;
export const SUBSITE_ROOT_FILES: readonly string[] = ROOT_FILES;

/** Which subsite a host is, or null for the main site. `ai.localhost:3000` counts, for a local check. */
export function subsiteOf(sites: readonly SubsiteRouting[], host: string | null | undefined): SubsiteRouting | null {
  const h = (host ?? "").trim().toLowerCase();
  return sites.find((s) => h.startsWith(`${s.sub}.`)) ?? null;
}

/** The main site's host for a subsite host (`ad.frenzsave.com` → `frenzsave.com`). */
export function mainHostOf(host: string): string {
  const bare = host.replace(/^[a-z0-9-]+\./i, "");
  // www is the main address (sign-in and its cookies live there; frenzsave.com 308s to it — owner 2026-12-06)
  return /^frenzsave\.com$/i.test(bare) ? `www.${bare}` : bare;
}

/**
 * The hosts that send their old pages to the subsites: production and local only. A Vercel preview (`*.vercel.app`)
 * has no subdomain twins, so it keeps serving the old pages.
 */
export function redirectsToSubsites(host: string | null | undefined): boolean {
  const h = (host ?? "").trim().toLowerCase().replace(/:\d+$/, "");
  return h === "frenzsave.com" || h === "www.frenzsave.com" || h === "localhost";
}

/**
 * What the middleware does with one request.
 *   rewrite  → serve the internal page (the address bar keeps the path)
 *   redirect → a permanent move to `to` (an absolute URL)
 *   pass     → nothing to do here; the normal middleware continues
 */
export function routeSubsites(sites: readonly SubsiteRouting[], input: { host: string; path: string; search: string; proto: string }): SubsiteRoute {
  const { host, search, proto } = input;
  const path = input.path.length > 1 ? input.path.replace(/\/+$/, "") : input.path;
  const site = subsiteOf(sites, host);
  if (site) {
    // Next's own files and the subsite's own API answer as they are
    if (path.startsWith("/_next/") || (site.apiPrefix && path.startsWith(site.apiPrefix))) return { kind: "pass" };
    if (site.pages.includes(path) || site.files.includes(path) || site.dynamicPages?.test(path)) {
      return { kind: "rewrite", to: `${site.folder}${path === "/" ? "" : path}${search}` };
    }
    // an old frenzsave.com address typed on the subdomain lands on its new page
    const legacy = site.legacy[path];
    if (legacy) return { kind: "redirect", to: `${proto}//${host}${legacy}${search}` };
    // everything else belongs to the main site: one copy of each page, never two
    return { kind: "redirect", to: `${proto}//${mainHostOf(host)}${input.path}${search}` };
  }
  if (!redirectsToSubsites(host)) return { kind: "pass" };
  const bare = host.replace(/^www\./i, "");
  for (const s of sites) {
    const legacy = s.legacy[path];
    if (legacy) return { kind: "redirect", to: `${proto}//${s.sub}.${bare}${legacy}${search}` };
    // the internal folder is never a public address on the main host
    if (path === s.folder || path.startsWith(`${s.folder}/`)) {
      return { kind: "redirect", to: `${proto}//${s.sub}.${bare}${path.slice(s.folder.length) || "/"}${search}` };
    }
  }
  return { kind: "pass" };
}
