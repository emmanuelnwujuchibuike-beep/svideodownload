import { applyMature, viewerSeesMature, type MatureMode } from "@/lib/social/mature";
import { createAdminClient } from "@/lib/supabase/admin";

import { flagsOf, isAccountVisibleTo, relationTo } from "./account-visibility";
import { friendIdSet } from "./friend-ids";
import { searchTags, type TrendingTag } from "./hashtags";
import { searchPlaces, type PlaceResult } from "./places";
import type { MediaKind, PostCard } from "./posts";
import { emptySearchResult } from "./search-shared";
import { searchSounds, type Sound } from "./sounds";

/**
 * Universal search — people + posts (videos/reels, photos, audio) + hashtags.
 * Public, privacy-safe reads via the service role. Text is sanitised before it
 * goes into PostgREST `or(...ilike...)` filters so punctuation can't break them.
 */

const hasSupabase =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

/** Strip characters that would break a PostgREST `or`/`ilike` filter. */
function clean(q: string): string {
  return q.replace(/[,%()*]/g, " ").replace(/#/g, "").trim().slice(0, 60);
}

export interface SearchPerson {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
  followersCount: number;
  /** Whether the viewer already follows them — so we never re-offer "Follow". */
  isFollowing: boolean;
}

export async function searchPeople(q: string, limit = 12, viewerId: string | null = null): Promise<SearchPerson[]> {
  if (!hasSupabase) return [];
  const term = clean(q);
  if (!term) return [];
  try {
    const db = createAdminClient();
    const { data } = await db
      .from("profiles")
      .select("id, handle, display_name, avatar_url, is_verified, followers_count, is_suspended, is_hidden")
      .or(`handle.ilike.%${term}%,display_name.ilike.%${term}%`)
      .order("followers_count", { ascending: false })
      .limit(limit * 2);
    // A hidden account is unsearchable for strangers but must stay findable by
    // its own friends (0082) — being unable to search up a friend you already
    // chat with would be a bug, not privacy.
    const friends = await friendIdSet(viewerId);
    const people = ((data ?? []) as Record<string, unknown>[])
      .filter((p) => p.handle && isAccountVisibleTo(flagsOf(p), relationTo(p.id as string, viewerId, friends)))
      .slice(0, limit);

    // Which of these the viewer already follows.
    let followingSet = new Set<string>();
    if (viewerId && people.length) {
      const { data: follows } = await db
        .from("follows")
        .select("following_id")
        .eq("follower_id", viewerId)
        .in("following_id", people.map((p) => p.id as string));
      followingSet = new Set(((follows ?? []) as { following_id: string }[]).map((f) => f.following_id));
    }

    return people.map((p) => ({
      id: p.id as string,
      handle: p.handle as string,
      displayName: (p.display_name as string) || `@${p.handle as string}`,
      avatarUrl: (p.avatar_url as string) ?? null,
      isVerified: (p.is_verified as boolean) ?? false,
      followersCount: (p.followers_count as number) ?? 0,
      isFollowing: followingSet.has(p.id as string),
    }));
  } catch {
    return [];
  }
}

const SEARCH_SELECT =
  "id, publisher_id, title, platform, media_kind, thumbnail_url, media_url, category, views_count, likes_count, comments_count, created_at, is_nsfw";

export async function searchPosts(
  q: string,
  opts: { kind?: MediaKind; limit?: number; viewerId?: string | null; matureMode?: MatureMode } = {},
): Promise<PostCard[]> {
  if (!hasSupabase) return [];
  const term = clean(q);
  if (!term) return [];
  try {
    let query = createAdminClient()
      .from("posts")
      .select(SEARCH_SELECT)
      .eq("status", "published")
      .eq("visibility", "public")
      .or(`title.ilike.%${term}%,description.ilike.%${term}%,category.ilike.%${term}%`)
      .order("hot_score", { ascending: false })
      .limit(opts.limit ?? 24);
    if (opts.kind) query = query.eq("media_kind", opts.kind);
    const [{ data }, seesMature] = await Promise.all([query, viewerSeesMature(opts.viewerId ?? null)]);
    const rows = (data ?? []) as Record<string, unknown>[];
    // mature posts (lib/social/mature.ts): left out on the website, covered in the apps, unless the viewer turned them on
    const matureIds = new Set(rows.filter((p) => p.is_nsfw === true).map((p) => p.id as string));
    const ownerById = new Map(rows.map((p) => [p.id as string, (p.publisher_id as string) ?? null]));
    const cards: PostCard[] = rows.map((p) => ({
      id: p.id as string,
      title: p.title as string,
      platform: p.platform as string,
      mediaKind: p.media_kind as MediaKind,
      thumbnailUrl: (p.thumbnail_url as string) ?? null,
      mediaUrl: (p.media_url as string) ?? null,
      category: (p.category as string) ?? null,
      viewsCount: (p.views_count as number) ?? 0,
      likesCount: (p.likes_count as number) ?? 0,
      commentsCount: (p.comments_count as number) ?? 0,
      createdAt: p.created_at as string,
    }));
    return applyMature(cards, matureIds, { seesMature, mode: opts.matureMode ?? "drop", viewerId: opts.viewerId ?? null, ownerId: (c) => ownerById.get(c.id) ?? null });
  } catch {
    return [];
  }
}

/**
 * `hashtag` and `place` joined the set with the Search & Explore redesign
 * (2026-08-24) — see lib/social/hashtags.ts and lib/social/places.ts for why
 * neither needed a new table. The existing names are unchanged: `/api/search`
 * is already called with `type=people` from the friends discovery search and
 * the comment @-mention autocomplete, and renaming them would break both.
 */
export type SearchType = "all" | "people" | "video" | "image" | "audio" | "sound" | "hashtag" | "place";

export interface SearchResult {
  people: SearchPerson[];
  posts: PostCard[];
  sounds: Sound[];
  tags: TrendingTag[];
  places: PlaceResult[];
}

export { emptySearchResult };

export async function searchAll(q: string, type: SearchType, viewerId: string | null = null, matureMode: MatureMode = "drop"): Promise<SearchResult> {
  const term = clean(q);
  if (!term) return emptySearchResult();
  if (type === "people") return { ...emptySearchResult(), people: await searchPeople(q, 30, viewerId) };
  if (type === "sound") return { ...emptySearchResult(), sounds: await searchSounds(q, 30) };
  if (type === "hashtag") return { ...emptySearchResult(), tags: await searchTags(q, 30) };
  if (type === "place") return { ...emptySearchResult(), places: await searchPlaces(q, viewerId, 30) };
  if (type === "video" || type === "image" || type === "audio") {
    return { ...emptySearchResult(), posts: await searchPosts(q, { kind: type, limit: 30, viewerId, matureMode }) };
  }
  /*
    "Top" is the only type that fans out. Each branch stays small — this is the
    tab that renders first, so its cost is the cost of every search — and the
    five reads run concurrently rather than in series.
  */
  const [people, posts, sounds, tags, places] = await Promise.all([
    searchPeople(q, 8, viewerId),
    searchPosts(q, { limit: 24, viewerId, matureMode }),
    searchSounds(q, 6),
    searchTags(q, 6),
    searchPlaces(q, viewerId, 4),
  ]);
  return { people, posts, sounds, tags, places };
}
