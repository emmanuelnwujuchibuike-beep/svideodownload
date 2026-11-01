/**
 * Exclusive affiliate links — pure and edge/client-safe (owner spec C + D1, 2026-11-01).
 *
 *   /x/<code>            the affiliate's OWN Exclusive (their profile, Exclusive tab)
 *   /x/<code>/<handle>   another creator's Exclusive — only if that creator opted in to affiliate promotion
 *
 * The code is issued once, on approval, by the database (8 characters from `abcdefghjkmnpqrstuvwxyz23456789`, never
 * changed). Nothing about the affiliate is trusted from the browser: the server resolves the code on every click and
 * records a CLICK; the browser only ever carries that click's random id (`xref`), which the server validates again
 * (exists, not expired, affiliate still approved) when it attributes it to a signed-in member.
 *
 * Where the click id travels, so login, sign-up, navigation and checkout can't drop it:
 *   · an httpOnly first-party cookie (XREF_COOKIE, up to XREF_COOKIE_MAX ids, 30 days) — survives the login redirect
 *     in the same browser;
 *   · `?xref=<id>` on the landing URL and on the "Sign in to subscribe" return path — survives a browser that doesn't
 *     share cookies with the one that clicked (an installed iOS PWA, an in-app browser);
 *   · the database, the moment the visitor is signed in (at the click, or at checkout BEFORE the payment opens).
 */

export const XAFF_CODE_RE = /^[a-hj-km-np-z2-9]{8}$/;
export const isXaffCode = (v: unknown): v is string => typeof v === "string" && XAFF_CODE_RE.test(v);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isClickId = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

export const XREF_PARAM = "xref";
export const XREF_COOKIE = "frenz_xref";
export const XREF_COOKIE_MAX = 5;
export const XREF_COOKIE_MAX_AGE = 30 * 86_400;

/** The permanent link to the affiliate's own Exclusive. */
export const ownLinkPath = (code: string) => `/x/${code}`;
/** A link to another creator's Exclusive (that creator must have opted in). */
export const creatorLinkPath = (code: string, handle: string) => `/x/${code}/${encodeURIComponent(handle.replace(/^@/, "").toLowerCase())}`;

/** The click ids in the cookie, newest first, valid ids only, at most XREF_COOKIE_MAX. */
export function parseXrefCookie(value: string | null | undefined): string[] {
  if (!value) return [];
  const out: string[] = [];
  for (const part of value.split(".")) {
    const id = part.trim().toLowerCase();
    if (isClickId(id) && !out.includes(id)) out.push(id);
    if (out.length >= XREF_COOKIE_MAX) break;
  }
  return out;
}

/** The cookie value with `id` first (the latest click — last click wins), de-duplicated, bounded. */
export function withXref(value: string | null | undefined, id: string): string {
  if (!isClickId(id)) return parseXrefCookie(value).join(".");
  return [id.toLowerCase(), ...parseXrefCookie(value).filter((x) => x !== id.toLowerCase())].slice(0, XREF_COOKIE_MAX).join(".");
}

/** `path` with `?xref=<id>` added (or replaced), keeping its other parameters. Only for same-site paths. */
export function withXrefParam(path: string, id: string | null | undefined): string {
  if (!id || !isClickId(id) || !path.startsWith("/") || path.startsWith("//")) return path;
  const [beforeHash, hash = ""] = path.split("#", 2) as [string, string?];
  const [p, query = ""] = beforeHash.split("?", 2) as [string, string?];
  const params = new URLSearchParams(query);
  params.set(XREF_PARAM, id.toLowerCase());
  return `${p}?${params.toString()}${hash ? `#${hash}` : ""}`;
}

/** The xref in a URL's query, or null. */
export function xrefFromSearch(search: string | URLSearchParams | null | undefined): string | null {
  if (!search) return null;
  const v = (typeof search === "string" ? new URLSearchParams(search) : search).get(XREF_PARAM);
  return isClickId(v) ? v.toLowerCase() : null;
}
