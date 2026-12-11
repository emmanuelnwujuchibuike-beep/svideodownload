import { isAdFreeRoute } from "./ad-free-routes";

/**
 * Monetag — the ad-type registry, snippet parser and tag resolver.
 *
 * ── Why Monetag is not an `ads`-table row ─────────────────────────────────────
 *
 * The `ads` table (see `ad-schema.ts`) is for PLACED units — a banner in a page
 * ZONE, rendered where an operator puts it. Monetag's products are the opposite:
 * a Multitag, In-Page Push, Push Notifications, a Vignette Banner and OnClick /
 * Popunder are all SELF-PLACING site-level loader `<script>` tags — Monetag itself
 * decides where and when they appear, from one tag in `<head>`. So they belong to
 * the site-level monetization settings and are emitted by `MonetagScript`, exactly
 * like the AdSense site script — not to the zone table.
 *
 * ── One tag per Monetag type ──────────────────────────────────────────────────
 *
 * Monetag's dashboard hands out a separate zone (a distinct `data-zone` id + JS
 * tag) per format. Adsterra's formats differ from Monetag's, so Monetag gets its
 * OWN typed units rather than being crammed into the banner-shaped `ads` row. The
 * legacy single `monetagSnippet` remains the primary Multitag (unchanged, so a
 * stored config is not disturbed); `monetagUnits` carries the per-type tags.
 *
 * ── Parsed, never injected ────────────────────────────────────────────────────
 *
 * Every snippet is PARSED into a structured `{ src, zone }` and re-emitted as a
 * real `<script>` — an admin free-text field that reached `<head>` as markup would
 * be a stored-XSS primitive. Only a clean `https` script URL is ever accepted;
 * anything else resolves to nothing. Same discipline as `verificationTags` and the
 * original `MonetagScript`.
 */

/** Every Monetag ad type the dashboard offers, in operator terms. */
export const MONETAG_AD_TYPES = [
  {
    id: "multitag",
    label: "Multitag",
    description: "One tag that serves all Monetag formats — the site-wide default.",
  },
  {
    id: "in_page_push",
    label: "In-Page Push",
    description: "A native-style push widget rendered in the page. No browser permission needed.",
  },
  {
    id: "push_notification",
    label: "Push Notifications",
    description:
      "Browser / OS push subscriptions. Runs in its own service worker (/monetag/sw.js), so the app's own notifications keep working.",
  },
  {
    id: "vignette_banner",
    label: "Vignette Banner",
    description: "A full-screen interstitial shown between page views.",
  },
  {
    id: "onclick_popunder",
    label: "OnClick (Popunder)",
    description: "Opens a monetised tab on the visitor's click. High-yield, but may affect an AdSense review.",
  },
] as const;

export type MonetagAdType = (typeof MONETAG_AD_TYPES)[number]["id"];

/** Just the ids, for the API enum and validation. */
export const MONETAG_AD_TYPE_IDS = MONETAG_AD_TYPES.map((t) => t.id) as [MonetagAdType, ...MonetagAdType[]];

const TYPE_SET = new Set<string>(MONETAG_AD_TYPE_IDS);

/** Whether a value is a known Monetag ad type. Fails closed on anything else. */
export function isMonetagAdType(value: unknown): value is MonetagAdType {
  return typeof value === "string" && TYPE_SET.has(value);
}

/** Admin display metadata for a type id (falls back to the raw id). */
export function monetagTypeMeta(id: string): { id: string; label: string; description: string } {
  return MONETAG_AD_TYPES.find((t) => t.id === id) ?? { id, label: id, description: "" };
}

/**
 * One configured Monetag tag: a type + the snippet pasted from the dashboard.
 *
 * Stored in `MonetizationSettings.monetagUnits`. Deliberately holds the raw
 * snippet (not a pre-parsed `{ src, zone }`) so the operator always sees exactly
 * what they pasted and re-parsing stays the single source of truth — the same
 * reason `monetagSnippet` is stored verbatim.
 */
export interface MonetagUnit {
  type: MonetagAdType;
  snippet: string;
  /**
   * Whether this format is live. Absent means TRUE.
   *
   * Owner, 2026-09-07: "when i switch off monetag in page or vignette it doesnt
   * go off untill i switch off general switch."
   *
   * There was no per-format switch at all. The only way to stop a format was
   * the DELETE button, which also destroys the snippet — so turning one off for
   * an afternoon meant fetching the tag from Monetag's dashboard again to turn
   * it back on. Nobody does that; they reach for the master switch instead,
   * which is exactly what was reported.
   *
   * Optional, and defaulting to on, because every unit already stored was
   * written before this existed and must keep serving.
   */
  enabled?: boolean;
}

/* ─────────────────────────────── page scope ─────────────────────────────────
 * Which pages Monetag may show on. The owner asked to pick pages rather than run
 * it site-wide, so Monetag is scoped to named SURFACES. The plan gate already
 * decides WHO sees ads (free/anon only); this decides WHERE.
 *
 * Matching is done on the CLIENT against `usePathname()` (the same reason the plan
 * gate is client-side — the server `<head>` can't read the path without
 * un-static-ing the marketing pages). So these matchers are pure + tested.
 */

export const MONETAG_SURFACES = [
  // Public
  { id: "home", label: "Home page", hint: "The landing page (/).", group: "Public" },
  { id: "downloader", label: "Downloader pages", hint: "Every per-platform download & SEO page — the highest-traffic ad surface.", group: "Public" },
  { id: "content", label: "Blog, Academy & Help", hint: "/blog, /academy, /learn, /glossary, /topics, /help.", group: "Public" },
  { id: "info", label: "Info & legal", hint: "/about, /pricing, /features, /developers and the legal pages.", group: "Public" },
  // App (signed-in) — each page individually, so the owner can target e.g. only Download.
  { id: "app-download", label: "Download page", hint: "/downloads — the signed-in downloader.", group: "App (signed-in)" },
  { id: "app-home", label: "Home feed", hint: "/home — the signed-in feed.", group: "App (signed-in)" },
  { id: "app-reels", label: "Reels", hint: "/reels.", group: "App (signed-in)" },
  { id: "app-explore", label: "Explore", hint: "/explore.", group: "App (signed-in)" },
  { id: "app-messages", label: "Messages", hint: "/messages.", group: "App (signed-in)" },
  { id: "app-friends", label: "Friends", hint: "/friends.", group: "App (signed-in)" },
  { id: "app-saved", label: "Saved", hint: "/saved.", group: "App (signed-in)" },
  { id: "app-search", label: "Search", hint: "/search.", group: "App (signed-in)" },
  { id: "app-notifications", label: "Notifications", hint: "/notifications.", group: "App (signed-in)" },
  { id: "app-account", label: "Account & settings", hint: "/account, /create.", group: "App (signed-in)" },
] as const;

/** Distinct surface groups, in display order, for the admin checklist. */
export const MONETAG_SURFACE_GROUPS = ["Public", "App (signed-in)"] as const;

export type MonetagSurfaceId = (typeof MONETAG_SURFACES)[number]["id"];

export const MONETAG_SURFACE_IDS = MONETAG_SURFACES.map((s) => s.id) as [MonetagSurfaceId, ...MonetagSurfaceId[]];

const SURFACE_SET = new Set<string>(MONETAG_SURFACE_IDS);

/** Whether a value is a known Monetag surface id. */
export function isMonetagSurfaceId(value: unknown): value is MonetagSurfaceId {
  return typeof value === "string" && SURFACE_SET.has(value);
}

const CONTENT_RE = /^\/(blog|academy|learn|glossary|topics|help)(\/|$)/;
const INFO_RE = /^\/(about|contact|pricing|features|developers|privacy|terms|dmca|trust|library)(\/|$)/;
// Operator, auth and dynamic entity pages are never a Monetag surface.
const SYSTEM_RE = /^\/(admin|login|welcome|auth|api|p|u)(\/|$)/;

/** First path segment → its specific app surface. `create` shares Account. */
const APP_SEGMENT_TO_SURFACE: Record<string, MonetagSurfaceId> = {
  downloads: "app-download",
  home: "app-home",
  reels: "app-reels",
  explore: "app-explore",
  messages: "app-messages",
  friends: "app-friends",
  saved: "app-saved",
  search: "app-search",
  notifications: "app-notifications",
  account: "app-account",
  create: "app-account",
};

/**
 * Which surface a path belongs to, or null for a page Monetag never shows on
 * (system/auth/operator pages). The app pages resolve to their OWN surface so the
 * owner can target one page (e.g. only Download) without lighting up the rest. A
 * single top-level segment that isn't a known static route is a per-platform
 * downloader/SEO page — those render at `/<slug>` from SEO_SLUGS.
 */
export function resolveMonetagSurface(pathname: string): MonetagSurfaceId | null {
  const p = pathname || "/";
  if (p === "/") return "home";
  if (CONTENT_RE.test(p)) return "content";
  if (INFO_RE.test(p)) return "info";
  const seg = p.match(/^\/([^/]+)/)?.[1] ?? "";
  if (APP_SEGMENT_TO_SURFACE[seg]) return APP_SEGMENT_TO_SURFACE[seg];
  if (SYSTEM_RE.test(p)) return null;
  if (/^\/[^/]+\/?$/.test(p)) return "downloader";
  return null;
}

/**
 * Whether Monetag may show on this path given the owner's page scope. `allPages`
 * (the default) shows everywhere; otherwise only the selected surfaces. A page
 * that resolves to no surface (system/auth) never shows Monetag.
 */
export function monetagAllowedOnPath(
  pathname: string,
  scope: { monetagAllPages: boolean; monetagSurfaces: string[] },
): boolean {
  // never on the sign-in or profile pages, whatever the scope (owner 2026-10-14)
  if (isAdFreeRoute(pathname)) return false;
  if (scope.monetagAllPages) return true;
  const surface = resolveMonetagSurface(pathname);
  return surface !== null && (scope.monetagSurfaces ?? []).includes(surface);
}

/*
  🔴 MONETAG PUSH GETS ITS OWN SERVICE WORKER (owner, 2026-12-11, option "B": keep the app's own pushes AND Monetag push).
  A service-worker registration holds ONE push subscription; Monetag's push inside /sw.js took the app's (07-27, likes
  and messages stopped). Monetag's tag reads an `sw` option from its own URL (`getOptionsFromUrl`: ["sw","swName",
  decodeURIComponent] in tag.min.js) — the worker file it registers. Pointing it at /monetag/sw.js gives Monetag a
  registration of its own, scoped to /monetag/ (no page lives there), with its own subscription. Added to the Push
  Notifications tag AND the Multitag (which can serve push too); an `sw` the operator pasted is kept as it is.
*/
export const MONETAG_PUSH_SW_PATH = "/monetag/sw.js";
/*
  What goes in the tag's `sw` option: the same file WITHOUT the leading slash. Monetag puts a "/" in front of
  it itself, so "/monetag/sw.js" became "//monetag/sw.js" = a different origin (https://monetag) and every
  registration failed (its own error event, measured live 2026-12-11: "The origin of the provided scriptURL
  ('https://monetag') does not match"). Without the slash it registers at /monetag/ (measured).
*/
export const MONETAG_PUSH_SW_OPTION = MONETAG_PUSH_SW_PATH.replace(/^\/+/, "");
const SW_TYPES = new Set<MonetagAdType>(["push_notification", "multitag"]);

/** The tag's src with Monetag's `sw` option set to its own worker (push-capable tags only). */
export function withMonetagSw(type: MonetagAdType, src: string): string {
  if (!SW_TYPES.has(type)) return src;
  try {
    const u = new URL(src);
    if (u.searchParams.has("sw")) return src;
    u.searchParams.set("sw", MONETAG_PUSH_SW_OPTION);
    return u.toString();
  } catch {
    return src;
  }
}

/** A resolved, renderable Monetag tag. */
export interface MonetagTag {
  type: MonetagAdType;
  /** Always an https URL — the only shape accepted. */
  src: string;
  /** The numeric Monetag zone id, when present in the snippet. */
  zone: string | null;
  /** Whether Cloudflare's Rocket Loader must skip this script (`data-cfasync=false`). */
  cfAsync: boolean;
}

/**
 * Extract the https script URL, `data-zone` and `data-cfasync` from a pasted
 * Monetag snippet. Returns null for anything that is not a clean https script tag
 * — inline code, raw markup, an http URL or an empty string all resolve to
 * nothing, never to something injected.
 */
export function parseMonetagSnippet(snippet: string | null | undefined): {
  src: string;
  zone: string | null;
  cfAsync: boolean;
} | null {
  const s = (snippet ?? "").trim();
  if (!s) return null;

  // Monetag hands out the src as an attribute (`src="…"`) OR in its inline loader
  // (`s.src='…'`). Match either — both are `src=<quote>URL<quote>`.
  const srcMatch = s.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
  let src = (srcMatch?.[1] ?? "").trim();
  if (src.startsWith("//")) src = `https:${src}`;
  // Only a clean https script URL — never inline code, markup or http.
  if (!/^https:\/\/[^\s"'<>]+$/i.test(src)) return null;

  /*
    The zone can arrive three ways, and MISSING it is the "valid tag but no ad"
    bug: the loader has no zone, so Monetag serves nothing.
      1. as an attribute: `data-zone="12345"`
      2. in Monetag's inline loader: `s.dataset.zone='12345'`
      3. in the src query itself: `…/tag.min.js?z=12345` (already carried by `src`)
    Cases 1 + 2 must be lifted onto the re-emitted script; case 3 rides along in
    the URL, so `zone` staying null there is correct.
  */
  const zone = s.match(/(?:data-zone|dataset\.zone)\s*=\s*["']?(\d{1,20})/i)?.[1] ?? null;
  const cfAsync = /data-cfasync\s*=\s*["']?false["']?/i.test(s);
  return { src, zone, cfAsync };
}

/* ───────────────────────────── moment placements ────────────────────────────
 * WHEN a Monetag tag loads. The owner asked to place a Monetag ad at specific
 * moments — after a download, on the HD reward, a full-screen interstitial, idle,
 * return and back-swipe. Monetag's formats are self-placing, so a "placement"
 * lazily LOADS the assigned Monetag zone's tag when the moment fires (deduped +
 * cooled-down on the client); Monetag then shows its ad on its own schedule.
 *
 * The browser moments (interstitial-on-nav, idle, return, back-swipe) are owned by
 * the MonetagPlacements client component directly; the flow moments (download
 * complete, rewarded) fire from the existing overlays via a window event.
 */

export const MONETAG_PLACEMENTS = [
  { id: "download_complete", label: "After a download completes", hint: "When a file finishes downloading." },
  {
    id: "fetch_result",
    label: "When a link's result appears",
    hint: "The moment a pasted link resolves and the quality options are shown.",
  },
  { id: "rewarded", label: "Rewarded (unlock HD / standard)", hint: "When the visitor unlocks a higher-quality download." },
  { id: "interstitial", label: "Full-screen interstitial", hint: "On a page change (navigation)." },
  { id: "idle", label: "When the visitor goes idle", hint: "After a few seconds with no interaction." },
  { id: "return", label: "On return", hint: "When the tab / app becomes visible again after being away." },
  { id: "backswipe", label: "On back-swipe", hint: "When the visitor taps or swipes back." },
] as const;

export type MonetagPlacementId = (typeof MONETAG_PLACEMENTS)[number]["id"];

export const MONETAG_PLACEMENT_IDS = MONETAG_PLACEMENTS.map((p) => p.id) as [
  MonetagPlacementId,
  ...MonetagPlacementId[],
];

const PLACEMENT_SET = new Set<string>(MONETAG_PLACEMENT_IDS);

export function isMonetagPlacementId(value: unknown): value is MonetagPlacementId {
  return typeof value === "string" && PLACEMENT_SET.has(value);
}

/**
 * The flow-moment window events. Re-exported from a tiny standalone module so the
 * homepage download/reward overlays can import just the two strings without
 * pulling this whole file (and its matchers) into the landing bundle.
 */
export { MONETAG_MOMENT_EVENTS } from "./monetag-events";

/** One configured moment placement: a moment + the Monetag tag to load then. */
export interface MonetagPlacement {
  moment: MonetagPlacementId;
  snippet: string;
}

/** A resolved placement — the moment plus its parsed, safe tag. */
export interface MonetagPlacementTag {
  moment: MonetagPlacementId;
  src: string;
  zone: string | null;
  cfAsync: boolean;
}

/**
 * Resolve the configured moment placements — one tag per moment, parsed and
 * validated. Returns nothing when the master `monetag` switch is off.
 */
export function resolveMonetagPlacements(input: {
  monetag: boolean;
  monetagPlacements: MonetagPlacement[];
}): MonetagPlacementTag[] {
  if (!input.monetag) return [];
  const out: MonetagPlacementTag[] = [];
  const seen = new Set<string>();
  for (const p of input.monetagPlacements ?? []) {
    if (!isMonetagPlacementId(p?.moment) || seen.has(p.moment)) continue;
    const parsed = parseMonetagSnippet(p?.snippet ?? "");
    if (!parsed) continue;
    seen.add(p.moment);
    out.push({ moment: p.moment, ...parsed });
  }
  return out;
}

/**
 * Resolve every renderable Monetag tag from the settings — the legacy Multitag
 * (`monetagSnippet`) plus each `monetagUnits` entry — parsed, validated and
 * de-duplicated by (src + zone) so the same tag pasted twice loads once.
 *
 * Returns nothing when the master `monetag` switch is off, so a single toggle
 * silences every Monetag format at once.
 */
export function resolveMonetagTags(input: {
  monetag: boolean;
  monetagSnippet: string;
  /**
   * Owner, 2026-10-16: In-Page Push and Vignette kept showing with every per-type unit off.
   * The Multitag serves EVERY format switched on in the Monetag dashboard, and it had no
   * switch of its own, so the only way to stop it was the master switch, which also stops
   * the direct link. Off = the Multitag is not loaded; the units, the moment placements and
   * the direct link are unaffected. Absent (older settings rows) = on, as before.
   */
  monetagMultitagEnabled?: boolean;
  monetagUnits: MonetagUnit[];
}): MonetagTag[] {
  if (!input.monetag) return [];

  const out: MonetagTag[] = [];
  const seen = new Set<string>();

  const add = (type: MonetagAdType, snippet: string, enabled = true) => {
    // A switched-off format resolves to nothing — same outcome as an empty
    // snippet, without losing the snippet.
    if (!enabled) return;
    const parsed = parseMonetagSnippet(snippet);
    if (!parsed) return;
    const key = `${parsed.src}|${parsed.zone ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ type, ...parsed, src: withMonetagSw(type, parsed.src) });
  };

  // The primary Multitag stays in its own field for back-compat.
  add("multitag", input.monetagSnippet ?? "", input.monetagMultitagEnabled !== false);
  for (const unit of input.monetagUnits ?? []) {
    if (isMonetagAdType(unit?.type)) add(unit.type, unit?.snippet ?? "", unit?.enabled !== false);
  }

  return out;
}
