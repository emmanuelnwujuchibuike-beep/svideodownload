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
