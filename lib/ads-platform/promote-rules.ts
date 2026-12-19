/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  PROMOTE A POST — which posts, which placements, how much of a video plays
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-12-19: "I want ad can be created directly from a post and it publish everywhere, just like Tiktok and
 * Snapchat, without uploading separate video. They can create ad from uploaded and select duration, format, type (by
 * view and duration), region and payment." Decisions the same day: one admin "Everywhere" price; a long video plays
 * its first part and the post opens for the rest; the iPhone app too, paid from the wallet.
 *
 * Pure: the server (promote-server.ts), the routes, the website and the app apply the same rules. Migration 0363 prices
 * it; these rules decide what may be priced.
 */
import type { AdCatalog } from "./offer";
import { STUDIO_PLACEMENT } from "./studio";

/** The post fields the rules read (posts table, migration 0007 onward). */
export interface PromotablePost {
  publisher_id: string;
  platform: string | null;
  status: string;
  visibility: string;
  audience?: string | null;
  media_kind: string;
  media_url: string | null;
  is_nsfw?: boolean | null;
  nsfw_locked?: boolean | null;
  archived_at?: string | null;
  scheduled_at?: string | null;
}

export type PromoteProblem = "not_yours" | "not_your_upload" | "not_published" | "not_public" | "mature" | "no_media";

/**
 * Why this post can't be promoted, or null. Only a member's OWN upload on Frenz (platform "frenz"): a video saved
 * from another site is someone else's work, and paying to push it would be advertising it without them.
 */
export function promoteProblem(post: PromotablePost, userId: string, now: number = Date.now()): PromoteProblem | null {
  if (post.publisher_id !== userId) return "not_yours";
  if (post.platform !== "frenz") return "not_your_upload";
  if (post.status !== "published" || post.archived_at || (post.scheduled_at && Date.parse(post.scheduled_at) > now)) return "not_published";
  if (post.visibility !== "public" || (post.audience && post.audience !== "public")) return "not_public";
  if (post.is_nsfw || post.nsfw_locked) return "mature";
  if ((post.media_kind !== "video" && post.media_kind !== "image") || !post.media_url || !/^https:\/\//.test(post.media_url)) return "no_media";
  return null;
}

/** What a member reads for each problem. */
export const PROMOTE_PROBLEM_TEXT: Record<PromoteProblem, string> = {
  not_yours: "You can only promote your own posts.",
  not_your_upload: "Only posts you uploaded to Frenz can be promoted — not videos saved from other sites.",
  not_published: "Promote a post once it's published.",
  not_public: "Only public posts can be promoted. Make this post public first.",
  mature: "Posts marked mature can't be promoted.",
  no_media: "Only posts with a photo or video can be promoted.",
};

/**
 * Everywhere = every placement on sale whose format shows this kind of media. The Apps Studio is left out (it shows
 * apps and websites only), and parseCatalog already left out the admin-only strip and the bundled reward slots.
 */
export function everywherePlacements(cat: AdCatalog, kind: "video" | "image"): { code: string; name: string; formatCode: string; maxSeconds: number | null }[] {
  return cat.placements
    .filter((p) => p.code !== STUDIO_PLACEMENT)
    .map((p) => ({ p, f: cat.formats.find((f) => f.code === p.format_code) }))
    // a format that takes a website link is the Studio's kind, whatever its code
    .filter(({ f }) => !!f && f.media_types.includes(kind) && !f.media_types.includes("link"))
    .map(({ p, f }) => ({ code: p.code, name: p.name, formatCode: p.format_code, maxSeconds: f!.max_duration_seconds }));
}

/** How much of the post's video plays in a placement: all of it, or the format's limit. Null = not a video / no limit. */
export function playSeconds(postSeconds: number | null, formatMax: number | null): number | null {
  if (formatMax === null) return postSeconds && postSeconds > 0 ? Math.ceil(postSeconds) : null;
  if (!postSeconds || postSeconds <= 0) return formatMax;
  return Math.min(Math.ceil(postSeconds), formatMax);
}

/**
 * Split a views target across the campaigns exactly as ad_everywhere_quote (0363) checks it: every campaign gets
 * total / n, and the campaign with the smallest id also takes the remainder.
 */
export function splitTarget(ids: readonly string[], total: number): Map<string, number> {
  const sorted = [...ids].sort();
  const base = Math.floor(total / sorted.length);
  const rest = total % sorted.length;
  return new Map(sorted.map((id, i) => [id, base + (i === 0 ? rest : 0)]));
}

/** The words the ad shows: the post's caption, cut to the headline's length on a word. */
export function promoteHeadline(caption: string | null, max: number): string {
  const t = (caption ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).trimEnd()}…`;
}
