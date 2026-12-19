/**
 * Explore 2.0's pure rules (owner brief, 2026-12-18): one video card for posts from /api/explore and from the paged
 * feed, the categories, de-duplication across sections and pages, and the topic → filtered view mapping. Every
 * figure shown comes from the server; nothing here invents a count, a rank or a trend.
 */
import type { ExplorePost, ExploreTopic, FeedItem } from "@frenzsave/sdk";

export type ExploreCategory = "for_you" | "videos" | "people" | "popular" | "following";

export const CATEGORIES: { key: ExploreCategory; label: string; signedInOnly?: boolean }[] = [
  { key: "for_you", label: "For You" },
  { key: "videos", label: "Videos" },
  { key: "people", label: "People" },
  { key: "popular", label: "Popular" },
  { key: "following", label: "Following", signedInOnly: true },
];

/** A video as every Explore card draws it. */
export interface DiscoverVideo {
  id: string;
  title: string;
  thumbnailUrl: string | null;
  mediaUrl: string | null;
  viewsCount: number | null;
  durationSec: number | null;
  createdAt: string | null;
  publisher: { handle: string; displayName: string; avatarUrl: string | null; isVerified?: boolean } | null;
  /** A mature post the viewer hasn't turned on: no picture was sent — the eye cover (features/mature/MatureCover). */
  covered?: true;
}

export function fromExplorePost(p: ExplorePost): DiscoverVideo {
  return {
    id: p.id,
    title: p.title ?? "",
    thumbnailUrl: p.thumbnailUrl,
    mediaUrl: p.mediaUrl,
    viewsCount: typeof p.viewsCount === "number" ? p.viewsCount : null,
    durationSec: null,
    createdAt: p.createdAt ?? null,
    publisher: p.publisher ? { handle: p.publisher.handle, displayName: p.publisher.displayName, avatarUrl: p.publisher.avatarUrl } : null,
    ...(p.covered ? { covered: true as const } : {}),
  };
}

export function fromFeedItem(f: FeedItem): DiscoverVideo {
  return {
    id: f.id,
    title: f.title,
    thumbnailUrl: f.thumbnailUrl,
    mediaUrl: f.mediaUrl,
    viewsCount: f.viewsCount,
    durationSec: f.durationSec,
    createdAt: f.createdAt,
    publisher: { handle: f.publisher.handle, displayName: f.publisher.displayName || f.publisher.handle, avatarUrl: f.publisher.avatarUrl, isVerified: f.publisher.isVerified },
    ...(f.covered ? { covered: true as const } : {}),
  };
}

/** Videos only (Explore is video first). */
export const videosOf = (posts: ExplorePost[]): DiscoverVideo[] => posts.filter((p) => p.mediaKind === "video").map(fromExplorePost);

/** Append a page, keeping the first copy of any id already on screen (pages and sections never repeat a video). */
export function appendUnique(existing: DiscoverVideo[], incoming: DiscoverVideo[], alsoShown: ReadonlySet<string> = new Set()): DiscoverVideo[] {
  const seen = new Set([...existing.map((v) => v.id), ...alsoShown]);
  const out = [...existing];
  for (const v of incoming) {
    if (seen.has(v.id)) continue;
    seen.add(v.id);
    out.push(v);
  }
  return out;
}

/** "1:05", "12:30", "1:02:03"; null when the server didn't say. */
export function durationLabel(sec: number | null | undefined): string | null {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec <= 0) return null;
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(r).padStart(2, "0")}`;
}

/** Where a topic leads: a category opens its Explore filter, a hashtag searches videos for it. */
export function topicTarget(t: Pick<ExploreTopic, "tag" | "source">): { kind: "category" | "hashtag"; value: string } {
  return t.source === "category" ? { kind: "category", value: t.tag.toLowerCase() } : { kind: "hashtag", value: t.tag.replace(/^#/, "") };
}

/** "#comedy" for a hashtag, "Comedy" for a category. */
export const topicLabel = (t: Pick<ExploreTopic, "tag" | "source">) => (t.source === "hashtag" ? `#${t.tag.replace(/^#/, "")}` : t.tag.charAt(0).toUpperCase() + t.tag.slice(1));

/**
 * Trending ranks, from the server's own order (owner design 2026-12-19: "#1", "#2" on the cards). The featured video
 * is the first in that order, so when it's shown the grid counts on from #2 — a rank is never invented or repeated.
 */
export function trendingRanks(featured: Pick<DiscoverVideo, "id"> | null, trending: Pick<DiscoverVideo, "id">[]): Map<string, number> {
  const first = featured ? 2 : 1;
  return new Map(trending.filter((v) => v.id !== featured?.id).map((v, i) => [v.id, i + first] as const));
}
