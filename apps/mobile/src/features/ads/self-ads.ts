/**
 * Frenz's own ads in the app (owner 2026-12-19: "make the self ad show on the app, not an ad network"). The campaigns
 * advertisers run on Frenz itself — the same serving list the website reads (GET /api/ads/self, one small JSON per
 * 5-minute bucket, identical for everyone and answered by the CDN) — shown as a Sponsored card in the Feed. No ad
 * network, no tracking SDK, no device identifier: an impression and a click are counted through the same
 * `track_ad_events` the website uses. With no live campaign, a Frenz feature card (an in-app screen) takes the place.
 *
 * Mirrors the website's rules (lib/ads-platform/serving-state.ts poolFor, eligibility.ts servableNow,
 * lib/monetization/plan-ads.ts): the admin's global switch, the placement and campaign page scopes, the campaign window
 * to the second, the format's longest video, and Business sees no ad. The app doesn't learn where the member is, so
 * place-targeted campaigns are left out — the website does the same while the place is unknown.
 */
import type { BillingPlan } from "@frenzsave/sdk";

export const FEED_PLACEMENT = "feed_banner";
export const FEED_PAGE = "feed";
/** The plan rule's name for the Feed ad (lib/monetization/plan-ads.ts PRO_AD_PLACEMENTS). */
export const FEED_PLAN_SLOT = "feed_inline";
/** One Sponsored card after every 8 posts; a Frenz feature card (no campaign live) only after every 16. */
export const AD_EVERY = 8;
export const HOUSE_EVERY = 16;
export const BUCKET_MS = 5 * 60 * 1000;

export type SelfAd = {
  c: string;
  cr: string;
  mediaType: "image" | "video" | "slides" | "link" | string;
  media: string;
  thumb: string | null;
  url: string;
  headline: string | null;
  body: string | null;
  sponsor: string;
  duration: number | null;
  w: number | null;
  h: number | null;
  start: string;
  end: string;
  pages: string[];
  locs?: unknown[];
  slides?: string[];
  /** 0363: a promoted post — its id (the ad opens the post in the app) and the seconds of its video that play */
  post?: string;
  play?: number | null;
};
type Placement = { pages: string[]; rules: { maxDurationSeconds: number | null }; ads: SelfAd[] };
export type SelfPayload = { v: 1; enabled: boolean; b: number; placements: Record<string, Placement> };

export function parsePayload(raw: unknown): SelfPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<SelfPayload>;
  if (r.v !== 1 || typeof r.enabled !== "boolean" || typeof r.b !== "number" || !r.placements || typeof r.placements !== "object") return null;
  return r as SelfPayload;
}

/** Which plans see the Feed ad: free and Pro do, Business sees none (owner 2026-10-12). */
export function planSeesFeedAd(plan: BillingPlan | null | undefined): boolean {
  return plan !== "business";
}

const time = (iso: string) => Date.parse(iso);
const pageMatches = (scope: readonly string[], page: string) => scope.includes("all_pages") || scope.includes(page);
const https = (u: string) => /^https:\/\/[^\s]+$/.test(u);

/** The ads this placement may show now, on this page. */
export function poolFor(p: SelfPayload | null, placement: string, page: string, now: number, failed: ReadonlySet<string> = new Set()): SelfAd[] {
  const pl = p?.enabled ? p.placements[placement] : undefined;
  if (!pl || !pageMatches(pl.pages, page)) return [];
  const max = pl.rules.maxDurationSeconds;
  return pl.ads.filter(
    (ad) =>
      !failed.has(ad.cr) &&
      !ad.locs?.length &&
      (!ad.pages.length || pageMatches(ad.pages, page)) &&
      time(ad.start) <= now &&
      now < time(ad.end) &&
      https(ad.url) &&
      (ad.mediaType === "image" || ad.mediaType === "video" || ad.mediaType === "slides" || ad.mediaType === "link") &&
      (ad.mediaType !== "video" || max === null || (ad.duration !== null && ad.duration > 0 && ad.duration <= max)),
  );
}

/** Where the ad cards go between the posts: after every `every` posts, never after the last one. */
export type Row<T> = { kind: "post"; post: T; id: string } | { kind: "ad"; n: number; id: string };
export function withAds<T extends { id: string }>(posts: readonly T[], every: number | null): Row<T>[] {
  const rows: Row<T>[] = [];
  posts.forEach((post, i) => {
    rows.push({ kind: "post", post, id: post.id });
    if (every && (i + 1) % every === 0 && i < posts.length - 1) rows.push({ kind: "ad", n: rows.filter((r) => r.kind === "ad").length, id: `ad:${i + 1}` });
  });
  return rows;
}

/** The ad for the n-th card: turns through the pool from a random start, so two cards in a row never match. */
export function adAt<T>(pool: readonly T[], n: number, offset: number): T | null {
  return pool.length ? (pool[(n + offset) % pool.length] ?? null) : null;
}

/** Frenz's own feature cards, shown when no campaign is live. In-app screens only — nothing sold, no website. */
export const HOUSE_PROMOS = [
  { id: "scan_rewatch", icon: "scan-outline", title: "Keep the posts you love", body: "Paste a Frenz post link in Scan & Rewatch to save it and watch it again.", cta: "Open Scan & Rewatch", route: "/scan-rewatch" },
  { id: "ai_video", icon: "sparkles-outline", title: "Make a video with Frenz AI", body: "Describe a scene, or bring a photo to life.", cta: "Try Frenz AI", route: "/ai-video" },
  { id: "story", icon: "aperture-outline", title: "Share a story", body: "Post a photo or video for 24 hours — everyone, friends or close friends.", cta: "Add to your story", route: "/create/story" },
  { id: "voice_clone", icon: "mic-outline", title: "Your own AI voice", body: "Clone your voice and use it in Lip sync.", cta: "Clone your voice", route: "/ai-voice-clone" },
] as const;
export type HousePromo = (typeof HOUSE_PROMOS)[number];

/* ───────────────────────────── loading (one per bucket) ───────────────────────────── */

let memo: { b: number; p: Promise<SelfPayload | null> } | null = null;

export function loadSelfAds(apiBaseUrl: string, now = Date.now(), fetcher: typeof fetch = fetch): Promise<SelfPayload | null> {
  const b = Math.floor(now / BUCKET_MS);
  if (memo?.b === b) return memo.p;
  const p = fetcher(`${apiBaseUrl}/api/ads/self?b=${b}`)
    .then((r) => (r.ok ? r.json() : null))
    .then(parsePayload)
    .catch(() => null); // fails EMPTY: no ad, never an error on the feed
  memo = { b, p };
  return p;
}

export function __resetSelfAds(): void {
  memo = null;
}

/* ───────────────────────────── counting ───────────────────────────── */

export type AdEvent = { id: string; c: string; cr: string; t: "impression" | "click"; p: string; v: null; ts: number };
export type HouseEvent = { slot: string; kind: "impression" | "click" };

/** The REST call for one batch: the same RPCs the website's ingest uses, with the public key. */
export function ingestRequest(supabaseUrl: string, anonKey: string, fn: "track_ad_events" | "track_house_ad_events", rows: unknown[], token: string | null): { url: string; init: RequestInit } {
  return {
    url: `${supabaseUrl}/rest/v1/rpc/${fn}`,
    init: { method: "POST", headers: { "content-type": "application/json", apikey: anonKey, authorization: `Bearer ${token ?? anonKey}` }, body: JSON.stringify({ p_rows: rows }) },
  };
}

/** The house slot name the admin's house-ad counts use: a lowercase id the RPC accepts. */
export const houseSlot = (promoId: string) => `app_feed_${promoId}`.slice(0, 40);

/*
  0363 — promote a post. The website's lib/ads-platform/promote-play.ts, here because the app can't import lib/ads-platform
  (promote-play.test.ts checks the two agree). A long post plays its first part, then starts over; the tap opens the post.
*/
export function promotedStopAt(ad: { post?: string; play?: number | null; mediaType: string }, fileSeconds: number): number | null {
  if (!ad.post || ad.mediaType !== "video" || !ad.play || ad.play <= 0) return null;
  return Number.isFinite(fileSeconds) && fileSeconds > ad.play + 0.25 ? ad.play : null;
}
export function promotedCta(ad: { post?: string; mediaType: string }): string | null {
  if (!ad.post) return null;
  return ad.mediaType === "video" ? "Watch full video" : "View post";
}
