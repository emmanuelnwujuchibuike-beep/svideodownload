/**
 * The feed's pure state logic (no React), so it can be tested without a phone:
 * merging pages without duplicates, and the optimistic like/save toggle with its
 * rollback when the server refuses.
 */
import type { FeedItem } from "@frenzsave/sdk";

/** Append a page, dropping any post already shown (the feed can shift between pages). */
export function mergePage(existing: FeedItem[], incoming: FeedItem[]): FeedItem[] {
  const seen = new Set(existing.map((i) => i.id));
  return [...existing, ...incoming.filter((i) => !seen.has(i.id))];
}

export type Reaction = "like" | "save";

/** The item after the viewer toggles a reaction — the count moves by exactly one, never below zero. */
export function toggled(item: FeedItem, type: Reaction): FeedItem {
  if (type === "like") {
    const on = !item.viewerLiked;
    return { ...item, viewerLiked: on, likesCount: Math.max(0, item.likesCount + (on ? 1 : -1)) };
  }
  const on = !item.viewerSaved;
  return { ...item, viewerSaved: on, savesCount: Math.max(0, item.savesCount + (on ? 1 : -1)) };
}

/** Replace one item in the list by id. */
export function replaceItem(items: FeedItem[], next: FeedItem): FeedItem[] {
  return items.map((i) => (i.id === next.id ? next : i));
}

/** What a post's media is, for the card: an image, a playable video, or only a picture of one. */
export type MediaPlan =
  | { kind: "image"; uri: string; aspect: number }
  | { kind: "video"; uri: string; poster: string | null; aspect: number }
  | { kind: "none" };

const MIN_ASPECT = 0.8; // 4:5 — taller media is shown cropped, like the website's "capped to one screen"
const MAX_ASPECT = 1.91;

export function mediaPlan(item: FeedItem, streamCustomerCode: string | null): MediaPlan {
  const w = item.mediaWidth ?? null;
  const h = item.mediaHeight ?? null;
  const natural = w && h && w > 0 && h > 0 ? w / h : item.mediaKind === "video" ? 9 / 16 : 1;
  const aspect = Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, natural));

  if (item.mediaKind === "image") {
    const uri = item.mediaUrl ?? item.thumbnailUrl;
    return uri ? { kind: "image", uri, aspect } : { kind: "none" };
  }
  if (item.mediaKind === "video") {
    const hls = item.streamUid && streamCustomerCode ? `https://customer-${streamCustomerCode}.cloudflarestream.com/${encodeURIComponent(item.streamUid)}/manifest/video.m3u8` : null;
    const uri = item.mediaUrl ?? hls;
    if (uri) return { kind: "video", uri, poster: item.thumbnailUrl, aspect };
    return item.thumbnailUrl ? { kind: "image", uri: item.thumbnailUrl, aspect } : { kind: "none" };
  }
  // Audio posts show their cover when there is one.
  return item.thumbnailUrl ? { kind: "image", uri: item.thumbnailUrl, aspect: 1 } : { kind: "none" };
}

/* ─────────── The rest of the website's card (owner 2026-12-18: "the feed page still lacks a lot") ─────────── */

/**
 * A Wow with a flavour (long-press the heart): liking with an emotion, or changing the emotion of a like you already
 * gave, never counts twice. `null` is a plain like.
 */
export function withEmotion(item: FeedItem, emotion: string | null): FeedItem {
  return { ...item, viewerLiked: true, viewerReactionEmotion: emotion, likesCount: item.viewerLiked ? item.likesCount : item.likesCount + 1 };
}

/** Repost on or off — the count moves by exactly one, never below zero. */
export function withRepost(item: FeedItem, on: boolean): FeedItem {
  if (!!item.viewerReposted === on) return item;
  return { ...item, viewerReposted: on, repostsCount: Math.max(0, (item.repostsCount ?? 0) + (on ? 1 : -1)) };
}

/** Following a creator shows on every post of theirs in the list, not just the one tapped. */
export function withFollow(items: FeedItem[], publisherId: string, on: boolean): FeedItem[] {
  return items.map((i) => (i.publisher.id === publisherId ? { ...i, isFollowing: on } : i));
}

/** Hide this post / Not interested / Mute creator: gone from the list now (mute also drops the creator's others). */
export function without(items: FeedItem[], drop: { postId?: string; publisherId?: string }): FeedItem[] {
  return items.filter((i) => i.id !== drop.postId && (!drop.publisherId || i.publisher.id !== drop.publisherId));
}

/** An album's slides (2+ items), or null for a single picture or video. */
export function albumOf(item: FeedItem): NonNullable<FeedItem["mediaItems"]> | null {
  const list = (item.mediaItems ?? []).filter((m) => !!m.url);
  return list.length > 1 ? list : null;
}

export type CaptionPart = { kind: "text" | "tag" | "mention"; text: string };

/** A caption with its #hashtags and @mentions picked out, so they can be tapped (the website's RichText). */
export function captionParts(text: string): CaptionPart[] {
  const parts: CaptionPart[] = [];
  const re = /(^|[^\w@#])([#@])([A-Za-z0-9_][A-Za-z0-9_.]{0,49})/g;
  let at = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const start = m.index + m[1]!.length;
    const word = m[3]!.replace(/\.+$/, "");
    if (start > at) parts.push({ kind: "text", text: text.slice(at, start) });
    parts.push({ kind: m[2] === "#" ? "tag" : "mention", text: `${m[2]}${word}` });
    at = start + 1 + word.length;
    re.lastIndex = at;
  }
  if (at < text.length) parts.push({ kind: "text", text: text.slice(at) });
  return parts;
}

/** "@ann reposted", "@ann and @ben reposted", "@ann and 3 others reposted" — from the server's own names and count. */
export function repostLine(badge: FeedItem["repostBadge"]): string | null {
  if (!badge || !badge.handles.length) return null;
  const [a, b] = badge.handles.map((h) => `@${h.replace(/^@/, "")}`);
  const others = Math.max(0, badge.count - 1);
  if (others === 0) return `${a} reposted`;
  if (others === 1 && b) return `${a} and ${b} reposted`;
  return `${a} and ${others} others reposted`;
}

/**
 * A fresh reshuffle token, like the website's (smart-feed.tsx `newFeedSeed`; owner: "every refresh should reshuffle
 * the feed post arrangement like TikTok"). A new one on every open and every pull-to-refresh; the same one for that
 * refresh's next pages, so scrolling on never reorders what you've already seen.
 */
export const newFeedSeed = () => Math.random().toString(36).slice(2, 10);

/** How many videos below the one in view are loaded ahead, and how many above are kept for a scroll back. */
export const WARM_AHEAD = 2;
export const WARM_BEHIND = 1;

/**
 * The feed's warm videos (owner 2026-12-18: "the feed video [should] load before it opens like TikTok"): the one in
 * view — or, before anything is, the first video at or below the top of the list — plus WARM_AHEAD after it and
 * WARM_BEHIND before it. `posts` is the feed in order, each marked video or not; `top` is the first visible index.
 */
export function warmVideoIds(posts: { id: string; video: boolean }[], top: number, inView: string | null): string[] {
  const videos = posts.map((p, i) => ({ ...p, i })).filter((p) => p.video);
  let at = inView ? videos.findIndex((v) => v.id === inView) : -1;
  if (at < 0) at = videos.findIndex((v) => v.i >= top);
  if (at < 0) return [];
  return videos.slice(Math.max(0, at - WARM_BEHIND), at + WARM_AHEAD + 1).map((v) => v.id);
}

/**
 * The feed is ready to be seen (lib/boot-signal.ts): there's nothing to wait for (the sign-in prompt, an error, no
 * video near the top), or the first video near the top has drawn its first frame.
 */
export function feedBootReady(s: { status: string; wantsSignIn: boolean; firstVideoAt: number; firstFramed: boolean }): boolean {
  if (s.wantsSignIn || s.status === "error") return true;
  if (s.status !== "ready") return false;
  return s.firstVideoAt < 0 || s.firstVideoAt > 1 || s.firstFramed;
}

/**
 * Which feed video plays (owner 2026-12-18: "when I scroll past a video it still plays the one I scrolled past until
 * it finishes"). The video that fills at least half the screen plays; if none does (short, wide videos), the first
 * one that is wholly on screen. A video you scrolled half past never keeps the screen, and a tall video takes over
 * as soon as it covers half the screen, even though most of it is still below.
 */
export const COVER_PERCENT = 50;
export const WHOLE_PERCENT = 90;
export function pickInView(covering: string[], whole: string[]): string | null {
  return covering[0] ?? whole[0] ?? null;
}
