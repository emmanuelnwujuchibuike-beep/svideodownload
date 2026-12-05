import "server-only";

import { avatarSrc } from "@/lib/media/avatar-url";
import { getHomeFeed, type FeedItem } from "@/lib/social/home-feed";
import { postViewHref } from "@/lib/social/post-url";
import { listUserPosts, type PostCard } from "@/lib/social/posts";
import { profilePath } from "@/lib/social/profile-url";
import { createAdminClient } from "@/lib/supabase/admin";

import { MAIN_SITE_URL } from "./site";

/**
 * What me.frenzsave.com shows of Frenz Social — read when a page is (re)generated (hourly), never per visitor and
 * never with a visitor's session.
 *
 * 🔴 THE PRIVACY RULE (owner chose "Include public content", 2026-12-05). A member appears here — their profile, their
 * posts, their name on a post — only when ALL hold:
 *   - the account is public (profiles.visibility = "public"), has a handle, is not suspended and not admin-hidden;
 *   - "Search engine indexing" is on (privacy_settings.allow_indexing — the privacy page's "Let Google show your
 *     profile"; on by default, so a member with no settings row counts as on, exactly as the app reads it).
 * And a post only when it is published, public and not marked sensitive (getHomeFeed for a signed-out viewer, which
 * also drops low-trust and discovery-opted-out accounts). `indexableIds` is that rule; every read below goes through it.
 *
 * 🔴 Only REAL content: without the service key (the GitHub build) nothing can be read, so these answer empty and the
 * pages say nothing rather than showing placeholders; the live server's first regeneration fills them.
 */

const hasDb = () => !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

export interface ProfileFlagsRow {
  id: string;
  handle: string | null;
  visibility: string | null;
  is_suspended: boolean | null;
  is_hidden: boolean | null;
}

export interface IndexingRow {
  user_id: string;
  allow_indexing: boolean | null;
}

/** Pure, for the test: the members who may appear on this site. */
export function indexableIds(profiles: readonly ProfileFlagsRow[], privacy: readonly IndexingRow[]): Set<string> {
  const off = new Set(privacy.filter((p) => p.allow_indexing === false).map((p) => p.user_id));
  return new Set(profiles.filter((p) => !!p.handle && p.visibility === "public" && !p.is_suspended && !p.is_hidden && !off.has(p.id)).map((p) => p.id));
}

async function readIndexable(ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const db = createAdminClient();
  const unique = [...new Set(ids)];
  const [profiles, privacy] = await Promise.all([
    db.from("profiles").select("id, handle, visibility, is_suspended, is_hidden").in("id", unique),
    db.from("privacy_settings").select("user_id, allow_indexing").in("user_id", unique),
  ]);
  // a read that fails shows nobody — never everybody
  if (profiles.error || privacy.error) return new Set();
  return indexableIds((profiles.data ?? []) as ProfileFlagsRow[], (privacy.data ?? []) as IndexingRow[]);
}

export interface ShowcaseAuthor {
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
}

export interface ShowcasePost {
  id: string;
  title: string;
  kind: "video" | "image" | "other";
  /** the cover: the stored one, or the photo itself; null = a video with none (its tile shows its first frame) */
  image: string | null;
  /** the video file or the full photo, played/shown in place on tap; null = only the app can open it */
  media: string | null;
  views: number;
  likes: number;
  createdAt: string;
  /** the post in the app on frenzsave.com */
  appHref: string;
  author: ShowcaseAuthor | null;
}

export interface ShowcaseCreator extends ShowcaseAuthor {
  followers: number;
}

/*
  COVERS LIKE DOWNLOAD HISTORY (owner, 2026-12-05: "They don't have a cover like history ... they should be like how
  the Download history show cover and how the Download history play and open videos instantly"). EVERY post keeps its
  real cover — the stored one, the photo itself, or (a video with none) its own first frame — and opens in place
  (features/social-site/player-script.ts). Covers stay light where it is free: a Supabase object goes through its image
  renderer at tile size (the app's own avatar/wallpaper path); media.frenzsave.com has no resizer, so those covers are
  served as they are, lazy-loaded below the first screen (Vercel's optimiser would be a billed line — hard law).
*/
const PUBLIC_OBJECT = "/storage/v1/object/public/";
const RENDER_IMAGE = "/storage/v1/render/image/public/";
export const TILE_WIDTH = 360;

/** Pure, for the test: a Supabase public object at tile size; anything else as it is. */
export function tileStill(url: string | null): string | null {
  if (!url) return null;
  if (url.includes(PUBLIC_OBJECT) && !url.includes("?") && !/\.gif$/i.test(url)) return `${url.replace(PUBLIC_OBJECT, RENDER_IMAGE)}?width=${TILE_WIDTH}&resize=contain&quality=70`;
  return url;
}

/** An avatar at one rendered size (192 px: sharp at the 96 px profile picture, one cached file for every place). */
const avatarOf = (url: string | null | undefined): string | null => {
  const abs = absolute(url);
  return abs ? avatarSrc(abs, 96) : null;
};

/** A frenzsave.com-relative address made absolute — on this host a relative /api/ path would only bounce back. */
export const absolute = (u: string | null | undefined): string | null => (!u ? null : u.startsWith("/") ? `${MAIN_SITE_URL}${u}` : u);

function kindOf(k: string | null | undefined): ShowcasePost["kind"] {
  return k === "video" ? "video" : k === "image" ? "image" : "other";
}

/** Pure, for the test: the post's cover picture — its stored cover, or the photo itself (tile-sized where free). */
export function stillOf(p: { thumbnailUrl: string | null; mediaUrl: string | null; mediaKind?: string | null }): string | null {
  return tileStill(absolute(p.thumbnailUrl) ?? (p.mediaKind === "image" ? absolute(p.mediaUrl) : null));
}

/** Pure, for the test: what opens on tap — the video file, or the full photo. */
export function mediaOf(p: { mediaUrl: string | null; mediaKind?: string | null }): string | null {
  return p.mediaKind === "video" || p.mediaKind === "image" ? absolute(p.mediaUrl) : null;
}

function fromFeed(item: FeedItem): ShowcasePost {
  return {
    id: item.id,
    title: item.title,
    kind: kindOf(item.mediaKind),
    image: stillOf(item),
    media: mediaOf(item),
    views: item.viewsCount,
    likes: item.likesCount,
    createdAt: item.createdAt,
    appHref: `${MAIN_SITE_URL}${postViewHref(item)}`,
    author: { handle: item.publisher.handle, displayName: item.publisher.displayName, avatarUrl: avatarOf(item.publisher.avatarUrl), isVerified: item.publisher.isVerified },
  };
}

export interface SocialShowcase {
  posts: ShowcasePost[];
  creators: ShowcaseCreator[];
}

/**
 * The trending public posts (photos and videos, the Feed's and the Reels' own trending order, alternated) with a
 * picture to show, and the creators behind them — only indexable members.
 */
export async function getSocialShowcase(limit = 24): Promise<SocialShowcase> {
  if (!hasDb()) return { posts: [], creators: [] };
  try {
    const [feed, reels] = await Promise.all([
      getHomeFeed({ viewerId: null, sort: "trending", format: "feed", limit: 40 }),
      getHomeFeed({ viewerId: null, sort: "trending", format: "reel", limit: 40 }),
    ]);
    const merged: FeedItem[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < Math.max(feed.items.length, reels.items.length); i++) {
      for (const it of [reels.items[i], feed.items[i]]) {
        if (!it || seen.has(it.id)) continue;
        seen.add(it.id);
        merged.push(it);
      }
    }
    const ok = await readIndexable(merged.map((i) => i.publisher.id));
    // a post with something to show: a cover, or a video whose first frame is its cover
    const posts = merged
      .filter((i) => ok.has(i.publisher.id))
      .map(fromFeed)
      .filter((p) => !!p.image || (p.kind === "video" && !!p.media))
      .slice(0, limit);

    // the creators of those posts, most followed first
    const authorIds = [...new Set(merged.filter((i) => ok.has(i.publisher.id)).map((i) => i.publisher.id))];
    let creators: ShowcaseCreator[] = [];
    if (authorIds.length) {
      const { data } = await createAdminClient().from("profiles").select("id, handle, display_name, avatar_url, is_verified, followers_count").in("id", authorIds);
      creators = ((data ?? []) as { id: string; handle: string; display_name: string | null; avatar_url: string | null; is_verified: boolean; followers_count: number }[])
        .filter((r) => ok.has(r.id) && !!r.handle)
        .sort((a, b) => b.followers_count - a.followers_count)
        .slice(0, 12)
        .map((r) => ({ handle: r.handle, displayName: r.display_name || r.handle, avatarUrl: avatarOf(r.avatar_url), isVerified: !!r.is_verified, followers: r.followers_count }));
    }
    return { posts, creators };
  } catch {
    return { posts: [], creators: [] };
  }
}

export interface CreatorPage extends ShowcaseCreator {
  bio: string | null;
  following: number;
  posts: ShowcasePost[];
  /** the profile in the app on frenzsave.com */
  appHref: string;
}

/** One creator's public page, or null — not found, OR not indexable (the page then answers 404, never a stub). */
export async function getCreatorPage(handle: string): Promise<CreatorPage | null> {
  if (!hasDb()) return null;
  try {
    const db = createAdminClient();
    const { data, error } = await db
      .from("profiles")
      .select("id, handle, display_name, bio, avatar_url, is_verified, followers_count, following_count, visibility, is_suspended, is_hidden")
      .eq("handle", handle)
      .maybeSingle();
    if (error || !data) return null;
    const row = data as ProfileFlagsRow & { display_name: string | null; bio: string | null; avatar_url: string | null; is_verified: boolean; followers_count: number; following_count: number };
    if (!(await readIndexable([row.id])).has(row.id)) return null;
    const cards: PostCard[] = await listUserPosts(row.id, null, 24);
    const author: ShowcaseAuthor = { handle: row.handle!, displayName: row.display_name || row.handle!, avatarUrl: avatarOf(row.avatar_url), isVerified: !!row.is_verified };
    return {
      ...author,
      bio: row.bio?.trim() || null,
      followers: row.followers_count,
      following: row.following_count,
      appHref: `${MAIN_SITE_URL}${profilePath(row.handle)}`,
      posts: cards.map((c) => ({
        id: c.id,
        title: c.title,
        kind: kindOf(c.mediaKind),
        image: stillOf(c),
        media: mediaOf(c),
        views: c.viewsCount,
        likes: c.likesCount,
        createdAt: c.createdAt,
        appHref: `${MAIN_SITE_URL}${postViewHref(c)}`,
        author,
      })),
    };
  } catch {
    return null;
  }
}

/** Every indexable creator with at least one follower, most followed first — the sitemap's profile entries. */
export async function listCreatorHandles(limit = 1000): Promise<string[]> {
  if (!hasDb()) return [];
  try {
    const { data, error } = await createAdminClient()
      .from("profiles")
      .select("id, handle, visibility, is_suspended, is_hidden")
      .not("handle", "is", null)
      .eq("visibility", "public")
      .eq("is_suspended", false)
      .eq("is_hidden", false)
      .gt("followers_count", 0)
      .order("followers_count", { ascending: false })
      .limit(limit);
    if (error) return [];
    const rows = (data ?? []) as ProfileFlagsRow[];
    const ok = await readIndexable(rows.map((r) => r.id));
    return rows.filter((r) => ok.has(r.id)).map((r) => r.handle!);
  } catch {
    return [];
  }
}
