/**
 * The "See all" warm-up's finder, in its OWN module: mobile-nav.tsx imports it with a dynamic import() AFTER the
 * page has loaded, so its bytes are never in the landing's or the Download page's first load (owner, 2026-11-02:
 * "make sure nothing touched the landing page weight, LCP and FCP").
 */
/** At most this many "See all" pages are warmed per page view — a long settings page never turns into a burst. */
export const SEE_ALL_WARM_MAX = 6;

/**
 * The "See all" links on the page, top first (owner, 2026-11-02: "all See all buttons should prefetch also, but one
 * at a time from the top … nothing should cause overheating"). Same-site paths only, each once, never the page you are
 * on, at most SEE_ALL_WARM_MAX. Document order IS top-to-bottom for these in-flow links. The caller hands each one to
 * `afterPageLoad`, whose queue runs one warm per slot after the page has loaded — never a burst, never before first paint.
 */
export function seeAllHrefs(root: ParentNode, origin: string, here: string, max = SEE_ALL_WARM_MAX): string[] {
  const out: string[] = [];
  for (const a of Array.from(root.querySelectorAll<HTMLAnchorElement>("a[href]"))) {
    if ((a.textContent ?? "").replace(/\s+/g, " ").trim() !== "See all") continue;
    let url: URL;
    try {
      url = new URL(a.getAttribute("href") ?? "", origin);
    } catch {
      continue;
    }
    if (url.origin !== origin) continue;
    const path = url.pathname + url.search;
    if (path === here || out.includes(path)) continue;
    out.push(path);
    if (out.length >= max) break;
  }
  return out;
}
