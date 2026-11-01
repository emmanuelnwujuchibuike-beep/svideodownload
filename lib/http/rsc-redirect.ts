/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  NEVER LET A PAGE ADDRESS ANSWER WITH THE RAW RSC PAYLOAD (owner, 2026-11-01)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner's screenshot: opening frenzsave.com "sometimes" showed a page of raw text — `1:"$Sreact.fragment"`,
 * `:HL[...]`, the theme script. That is Next's RSC (flight) payload, `Content-Type: text/x-component`, shown as the
 * document.
 *
 * How a page URL gets one:
 *   1. Every client-side navigation / prefetch fetches the RSC payload at `<path>?_rsc=<hash>` with `RSC: 1`. The
 *      `_rsc` parameter is the ONLY thing that keeps that payload's cache key apart from the page's, because caches
 *      in front of us ignore `Vary: rsc` (measured 2026-11-01: Cloudflare caches `/` — `cf-cache-status: HIT` — and
 *      answered an `RSC: 1` request for `/` with the cached HTML, i.e. one entry per URL whatever the header).
 *   2. When OUR middleware redirects such a request (a guest's /downloads → /, an app-only page → /login, /u/chris →
 *      /chris), the browser follows the redirect itself and FORWARDS `RSC: 1` — but the Location has no `_rsc`. So the
 *      payload is fetched at the bare page address (`/`, `/login?next=…`) and any cache that ignores Vary (a CDN, a
 *      browser cache, a proxy) can file it as that page. The next ordinary visit is served the payload.
 *      (Next documents this in fetch-server-response.js; its own fix, `experimental.validateRSCRequestHeaders`, is
 *      off in stable builds.)
 *   3. The guest sign-in redirect also copied `_rsc` into `next`, so after signing in the browser loaded a real page
 *      at an address carrying `_rsc` — the key under which the payload lives.
 *
 * So: a redirect answering an RSC request carries the request's `_rsc` onto its Location (the followed request stays
 * on the RSC key), an RSC request that arrives at a bare address anyway (another redirect, a bot) is sent to the same
 * address WITH `_rsc` before anything renders, those redirects say `private, no-store`, and `_rsc` never leaks into a
 * sign-in `next`. Pure functions, edge-safe; middleware.ts applies them.
 */

export const RSC_PARAM = "_rsc";
/** The value put on a bare RSC request's address — any value keeps the payload off the page's cache key. */
export const BARE_RSC_MARKER = "0";
export const NO_STORE = "private, no-store, max-age=0";

type HeaderBag = { get(name: string): string | null };

export const isRscRequest = (headers: HeaderBag): boolean => headers.get("rsc") === "1";

/**
 * Where a bare RSC request (an `RSC: 1` GET/HEAD with no `_rsc`) must go instead: its own address with `_rsc` added.
 * null for everything else — a page load, an RSC request already keyed, an API, a static file.
 */
export function bareRscTarget(url: URL, method: string, headers: HeaderBag): URL | null {
  if (method !== "GET" && method !== "HEAD") return null;
  if (!isRscRequest(headers) || url.searchParams.has(RSC_PARAM)) return null;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_next/")) return null;
  const to = new URL(url.href);
  to.searchParams.set(RSC_PARAM, BARE_RSC_MARKER);
  return to;
}

/** A redirect target for an RSC request keeps the request's `_rsc` (or gets the marker), so the followed fetch is never keyed as a page. */
export function rscSafeLocation(target: URL, requestUrl: URL, headers: HeaderBag): URL {
  if (!isRscRequest(headers) || target.origin !== requestUrl.origin) return target;
  const to = new URL(target.href);
  to.searchParams.set(RSC_PARAM, requestUrl.searchParams.get(RSC_PARAM) || BARE_RSC_MARKER);
  return to;
}

/** A `next=` / return address without Next's internal `_rsc` (it must never become part of a real page address). */
export function withoutRscParam(pathAndQuery: string): string {
  const q = pathAndQuery.indexOf("?");
  if (q < 0) return pathAndQuery;
  const hashAt = pathAndQuery.indexOf("#", q);
  const query = pathAndQuery.slice(q + 1, hashAt < 0 ? undefined : hashAt);
  const hash = hashAt < 0 ? "" : pathAndQuery.slice(hashAt);
  const params = new URLSearchParams(query);
  if (!params.has(RSC_PARAM)) return pathAndQuery;
  params.delete(RSC_PARAM);
  const rest = params.toString();
  return `${pathAndQuery.slice(0, q)}${rest ? `?${rest}` : ""}${hash}`;
}
