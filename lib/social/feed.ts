import { applyMature, viewerSeesMature, type MatureMode } from "@/lib/social/mature";
import { getCached } from "@/lib/cache";
import { createAdminClient } from "@/lib/supabase/admin";

import { flagsOf, isAccountVisibleTo, relationTo } from "./account-visibility";
import { type Category } from "./categories";
import { friendIdSet } from "./friend-ids";
import type { PostCard } from "./posts";

/**
 * Discovery feed (Explore / trending). Only PUBLIC, published posts appear.
 * Privacy always wins: publishers who hid themselves from recommendations
 * (`show_in_recommendations=false`), are suspended, or block the viewer are
 * excluded. A per-publisher diversity cap stops one creator monopolising the
 * feed. Scoring is precomputed into `posts.hot_score` (see migration 0009).
 */

const hasSupabase =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

export interface TrendingSettings {
  wView: number;
  wDownload: number;
  wLike: number;
  wSave: number;
  wShare: number;
  wComment: number;
  gravity: number;
  maxAgeHours: number;
  diversityCap: number;
  /** Hide creators below this trust score from the discovery feed (0 = off). */
  feedTrustMin: number;
}

export const DEFAULT_TRENDING: TrendingSettings = {
  wView: 1,
  wDownload: 4,
  wLike: 3,
  wSave: 5,
  wShare: 6,
  wComment: 4,
  gravity: 1.5,
  maxAgeHours: 168, // 7 days
  diversityCap: 2,
  feedTrustMin: 0,
};

let trendingCache: { at: number; value: TrendingSettings } | null = null;

export async function getTrendingSettings(): Promise<TrendingSettings> {
  if (trendingCache && Date.now() - trendingCache.at < 60_000) return trendingCache.value;
  if (!hasSupabase) return DEFAULT_TRENDING;
  try {
    const { data } = await createAdminClient()
      .from("settings")
      .select("value")
      .eq("key", "trending")
      .maybeSingle();
    const merged = { ...DEFAULT_TRENDING, ...((data?.value ?? {}) as Partial<TrendingSettings>) };
    trendingCache = { at: Date.now(), value: merged };
    return merged;
  } catch {
    return DEFAULT_TRENDING;
  }
}

export async function setTrendingSettings(s: TrendingSettings): Promise<void> {
  await createAdminClient().from("settings").upsert({ key: "trending", value: s }, { onConflict: "key" });
  trendingCache = null;
}

/** Recompute trust scores for all (non-suspended) accounts. */
export async function recomputeTrustScores(): Promise<number> {
  if (!hasSupabase) return 0;
  const { data } = await createAdminClient().rpc("recompute_trust_scores");
  return (data as number) ?? 0;
}

/** Recompute hot_score for recent posts using the admin-tuned weights. */
export async function recomputeHotScores(): Promise<number> {
  if (!hasSupabase) return 0;
  const s = await getTrendingSettings();
  const { data } = await createAdminClient().rpc("recompute_hot_scores", {
    w_view: s.wView,
    w_download: s.wDownload,
    w_like: s.wLike,
    w_save: s.wSave,
    w_share: s.wShare,
    w_comment: s.wComment,
    gravity: s.gravity,
    max_age_hours: s.maxAgeHours,
  });
  return (data as number) ?? 0;
}

interface FeedRow {
  id: string;
  publisher_id: string;
  title: string;
  platform: string;
  media_kind: PostCard["mediaKind"];
  thumbnail_url: string | null;
  media_url: string | null;
  category: string | null;
  views_count: number;
  likes_count: number;
  comments_count: number;
  created_at: string;
  is_nsfw?: boolean;
}

export type FeedSort = "trending" | "recent";

/**
 * A privacy-filtered, diversity-capped page of the public discovery feed.
 * Cached briefly per (sort, category, limit, viewer): discovery content is shared,
 * so anonymous/SEO traffic hits one warm entry instead of re-running the queries.
 */
export async function getFeed(opts: {
  sort: FeedSort;
  category?: Category | null;
  viewerId: string | null;
  limit?: number;
  /**
   * Override the per-publisher diversity cap. The feed defaults to a small cap so
   * one prolific creator can't dominate discovery — right for the feed, wrong for
   * the landing mockup's reels deck, which wants EVERY public reel even though the
   * library today comes from just a few publishers. Pass a large number there.
   */
  diversityCap?: number;
  /** Only posts from the last N days (Explore's "Popular this week" ranks the week's posts by hot score). */
  sinceDays?: number | null;
  /** Only this kind of media (Explore is video first). */
  kind?: PostCard["mediaKind"] | null;
  /** Mature posts for a viewer who hasn't turned them on: covered (the apps) or left out (default, the website). */
  matureMode?: MatureMode;
  /**
   * "new": only people outside the viewer's circle — never the viewer, anyone they follow, or a friend (the app's
   * Explore, owner 2026-12-19: "other tab should be people outside their following friend and all, new people").
   * Ignored when signed out (everyone is new).
   */
  circle?: "new" | null;
  /** Which page of the ranked list (0-based): each page reads the next window of ranked rows. */
  page?: number;
}): Promise<PostCard[]> {
  if (!hasSupabase) return [];
  const limit = opts.limit ?? 24;
  const category = opts.category ?? null;
  const cap = opts.diversityCap;
  const since = opts.sinceDays ?? null;
  const kind = opts.kind ?? null;
  const mode = opts.matureMode ?? "drop";
  const circle = opts.viewerId && opts.circle === "new" ? "new" : null;
  const page = Math.max(0, Math.min(50, Math.floor(opts.page ?? 0)));
  const key = `feed:${opts.sort}:${category ?? "all"}:${limit}:${cap ?? "d"}:${since ?? "-"}:${kind ?? "any"}:${opts.viewerId ?? "anon"}:${mode}:${circle ?? "-"}:${page}`;
  return getCached(key, 45, () => loadFeed(opts.sort, category, opts.viewerId, limit, cap, since, kind, mode, circle, page));
}

async function loadFeed(
  sort: FeedSort,
  category: Category | null,
  viewerId: string | null,
  limit: number,
  diversityCapOverride?: number,
  sinceDays: number | null = null,
  kind: PostCard["mediaKind"] | null = null,
  matureMode: MatureMode = "drop",
  circle: "new" | null = null,
  page = 0,
): Promise<PostCard[]> {
  try {
    const db = createAdminClient();
    // outside the circle drops more rows, so it reads a wider window
    const window = limit * (circle ? 6 : 4);
    const settings = await getTrendingSettings();
    const diversityCap = diversityCapOverride ?? settings.diversityCap;
    const seesMature = await viewerSeesMature(viewerId);

    let q = db
      .from("posts")
      .select("id, publisher_id, title, platform, media_kind, thumbnail_url, media_url, category, views_count, likes_count, comments_count, created_at, is_nsfw")
      .eq("status", "published")
      .eq("visibility", "public")
      .range(page * window, page * window + window - 1); // over-fetch for filtering + diversity
    if (category) q = q.eq("category", category);
    if (kind) q = q.eq("media_kind", kind);
    if (sinceDays) q = q.gte("created_at", new Date(Date.now() - sinceDays * 86_400_000).toISOString());
    q = sort === "recent"
      ? q.order("created_at", { ascending: false })
      : q.order("hot_score", { ascending: false }).order("created_at", { ascending: false });

    const { data } = await q;
    let rows = (data as FeedRow[]) ?? [];
    // mature posts (lib/social/mature.ts): left out on the website, covered in the apps, unless the viewer turned them on
    const matureIds = new Set(rows.filter((r) => r.is_nsfw).map((r) => r.id));
    if (!seesMature && matureMode === "drop") rows = rows.filter((r) => !r.is_nsfw || r.publisher_id === viewerId);
    if (rows.length === 0) return [];

    const publisherIds = [...new Set(rows.map((r) => r.publisher_id))];
    // friendIdSet rides IN the batch — it only needs viewerId, so awaiting it
    // after this was a free extra round trip on the feed's critical path.
    const [{ data: profs }, { data: privs }, blocks, friends, follows, followers] = await Promise.all([
      db.from("profiles").select("id, handle, display_name, avatar_url, is_suspended, is_hidden, trust_score").in("id", publisherIds),
      db.from("privacy_settings").select("user_id, show_in_recommendations").in("user_id", publisherIds),
      viewerId
        ? db.from("blocks").select("blocker_id, blocked_id").or(`blocker_id.eq.${viewerId},blocked_id.eq.${viewerId}`)
        : Promise.resolve({ data: [] as { blocker_id: string; blocked_id: string }[] }),
      friendIdSet(viewerId),
      circle && viewerId
        ? db.from("follows").select("following_id").eq("follower_id", viewerId).in("following_id", publisherIds)
        : Promise.resolve({ data: [] as { following_id: string }[] }),
      // owner 2026-12-19: "not their friends or follower" — people who follow the viewer are in the circle too
      circle && viewerId
        ? db.from("follows").select("follower_id").eq("following_id", viewerId).in("follower_id", publisherIds)
        : Promise.resolve({ data: [] as { follower_id: string }[] }),
    ]);
    // outside the circle: never the viewer, someone they follow, someone who follows them, or a friend
    const inCircle = new Set<string>(
      circle && viewerId
        ? [
            viewerId,
            ...friends,
            ...((follows.data ?? []) as { following_id: string }[]).map((f) => f.following_id),
            ...((followers.data ?? []) as { follower_id: string }[]).map((f) => f.follower_id),
          ]
        : [],
    );

    const profRows = (profs ?? []) as { id: string; handle: string | null; display_name: string | null; avatar_url: string | null; is_suspended: boolean; is_hidden: boolean; trust_score: number }[];
    const profById = new Map(profRows.map((p) => [p.id, p]));
    // Per-viewer since 0082: a suspension is invisible to all, an admin hide only
    // to people the author isn't friends with. (Note the unrelated `hidden` set
    // below — that one is the creator's own "show in recommendations" opt-out.)
    const suspended = new Set(
      profRows.filter((p) => !isAccountVisibleTo(flagsOf(p), relationTo(p.id, viewerId, friends))).map((p) => p.id),
    );
    // Shadow-discount: keep low-trust creators out of discovery.
    const lowTrust = new Set(
      settings.feedTrustMin > 0
        ? profRows.filter((p) => (p.trust_score ?? 0) < settings.feedTrustMin).map((p) => p.id)
        : [],
    );
    const hidden = new Set(
      ((privs ?? []) as { user_id: string; show_in_recommendations: boolean }[])
        .filter((p) => !p.show_in_recommendations)
        .map((p) => p.user_id),
    );
    const blocked = new Set<string>();
    for (const b of (blocks.data ?? []) as { blocker_id: string; blocked_id: string }[]) {
      blocked.add(b.blocker_id === viewerId ? b.blocked_id : b.blocker_id);
    }

    const perPublisher = new Map<string, number>();
    const out: PostCard[] = [];
    for (const r of rows) {
      if (
        suspended.has(r.publisher_id) ||
        lowTrust.has(r.publisher_id) ||
        hidden.has(r.publisher_id) ||
        blocked.has(r.publisher_id) ||
        inCircle.has(r.publisher_id)
      )
        continue;
      const n = perPublisher.get(r.publisher_id) ?? 0;
      if (n >= diversityCap) continue;
      perPublisher.set(r.publisher_id, n + 1);
      out.push({
        id: r.id,
        title: r.title,
        platform: r.platform,
        mediaKind: r.media_kind,
        thumbnailUrl: r.thumbnail_url,
        mediaUrl: r.media_url,
        category: r.category,
        viewsCount: r.views_count,
        likesCount: r.likes_count,
        commentsCount: r.comments_count,
        createdAt: r.created_at,
        ...(() => {
          const p = profById.get(r.publisher_id);
          return p?.handle ? { publisher: { id: p.id, handle: p.handle, displayName: p.display_name || `@${p.handle}`, avatarUrl: p.avatar_url ?? null } } : {};
        })(),
      });
      if (out.length >= limit) break;
    }
    return applyMature(out, matureIds, { seesMature, mode: matureMode, viewerId, ownerId: (c) => c.publisher?.id ?? null });
  } catch {
    return [];
  }
}
