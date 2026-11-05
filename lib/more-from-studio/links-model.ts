/**
 * "More from Frenz Studio" — the owner's other projects (e.g. ConvertEasy), listed in a modal next to the paste box on
 * the landing and the Download page (owner, 2026-11-05: "a more from frenz studio button close to the placeholder … that
 * open a modal that has links of platform i uploaded from admin dashboard, the links should show the website og image
 * and description").
 *
 * Pure: no database, no fetch — the shapes, the bounds and the normalisers, shared by the server reader
 * (lib/more-from-studio/links.ts), the admin route and the admin editor. Stored as ONE row in the existing `settings` table under
 * `STUDIO_LINKS_KEY`, so there is no new table or migration.
 */

export const STUDIO_LINKS_KEY = "studio_links";
export const STUDIO_MAX_LINKS = 8;
export const STUDIO_TITLE_MAX = 80;
export const STUDIO_DESCRIPTION_MAX = 220;
export const STUDIO_URL_MAX = 2048;

export interface StudioLink {
  id: string;
  /** the page visitors are sent to (https only) */
  url: string;
  title: string;
  description: string;
  /** the site's og:image — rehosted on our R2 when it is configured, else the site's own URL; "" when it has none */
  image: string;
  /** og:site_name, else the host */
  siteName: string;
  /** hidden links stay in the admin list but are not shown to visitors */
  enabled: boolean;
}

export interface StudioLinksSettings {
  links: StudioLink[];
}

export const DEFAULT_STUDIO_LINKS: StudioLinksSettings = { links: [] };

const clip = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** An https URL we are willing to link to or show, else null. */
export function cleanHttpsUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > STUDIO_URL_MAX) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function normalizeStudioLink(v: unknown): StudioLink | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const url = cleanHttpsUrl(r.url);
  const id = typeof r.id === "string" && /^[a-z0-9-]{1,40}$/i.test(r.id) ? r.id : null;
  if (!url || !id) return null;
  const host = new URL(url).hostname.replace(/^www\./, "");
  return {
    id,
    url,
    title: clip(r.title, STUDIO_TITLE_MAX) || host,
    description: clip(r.description, STUDIO_DESCRIPTION_MAX),
    image: cleanHttpsUrl(r.image) ?? "",
    siteName: clip(r.siteName, STUDIO_TITLE_MAX) || host,
    enabled: r.enabled !== false,
  };
}

export function normalizeStudioLinks(v: unknown): StudioLinksSettings {
  const raw = v && typeof v === "object" ? (v as { links?: unknown }).links : null;
  if (!Array.isArray(raw)) return { links: [] };
  const seen = new Set<string>();
  const links: StudioLink[] = [];
  for (const item of raw) {
    const link = normalizeStudioLink(item);
    if (!link || seen.has(link.id)) continue;
    seen.add(link.id);
    links.push(link);
    if (links.length >= STUDIO_MAX_LINKS) break;
  }
  return { links };
}

/** What visitors see: enabled links only. */
export function visibleStudioLinks(s: StudioLinksSettings): StudioLink[] {
  return s.links.filter((l) => l.enabled);
}

/** The distinct origins of the links, for the preconnect handshake. */
export function studioOrigins(links: StudioLink[]): string[] {
  return [...new Set(links.map((l) => new URL(l.url).origin))];
}

// ── Open Graph parsing (pure; the fetch lives in lib/more-from-studio/links.ts) ─────────────────────────────────────────────────

export interface OgData {
  title: string;
  description: string;
  image: string;
  siteName: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " " };
function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k in ENTITIES) return ENTITIES[k] ?? m;
    if (k.startsWith("#x")) return String.fromCodePoint(parseInt(k.slice(2), 16) || 32);
    if (k.startsWith("#")) return String.fromCodePoint(parseInt(k.slice(1), 10) || 32);
    return m;
  });
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4] ?? "") : null;
}

/** Reads og:/twitter: tags (and <title>/description as fallbacks) from a page's HTML; relative image URLs resolve against `pageUrl`. */
export function parseOg(html: string, pageUrl: string): OgData {
  const head = html.slice(0, 400_000);
  const meta = new Map<string, string>();
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const key = (attr(tag, "property") ?? attr(tag, "name"))?.toLowerCase();
    const content = attr(tag, "content");
    if (key && content != null && !meta.has(key)) meta.set(key, decode(content).trim());
  }
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];
  const pick = (...keys: string[]) => keys.map((k) => meta.get(k)).find((v) => v) ?? "";
  const rawImage = pick("og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src");
  let image = "";
  if (rawImage) {
    try {
      image = cleanHttpsUrl(new URL(rawImage, pageUrl).toString()) ?? "";
    } catch {
      image = "";
    }
  }
  return {
    title: clip(pick("og:title", "twitter:title") || (titleTag ? decode(titleTag) : ""), STUDIO_TITLE_MAX),
    description: clip(pick("og:description", "twitter:description", "description"), STUDIO_DESCRIPTION_MAX),
    image,
    siteName: clip(pick("og:site_name", "application-name"), STUDIO_TITLE_MAX),
  };
}
