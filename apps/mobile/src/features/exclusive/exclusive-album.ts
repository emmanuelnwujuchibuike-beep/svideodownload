/**
 * A subscribed Exclusive album in the stream slides sideways (owner 2026-12-19: "multiple exclusive posts doesn't
 * slide to show, it just lock as single post"). The feed sends only an album's first item; when the card comes on
 * screen its items are read the way the opened post reads them (GET /api/sub/posts/[id]: access checked, short links).
 * They are kept per post until a minute before the links lapse. No imports beyond types, so it is tested on its own.
 */
import type { ExclusivePostOpen } from "@frenzsave/sdk";

export type AlbumItem = ExclusivePostOpen["media"][number];

/** Links are dropped this long before they lapse, so a slide never loads a dead link. */
export const ALBUM_SLACK_MS = 60_000;

/** Whether a card shows its album: more than one item, and the viewer may see it. */
export function wantsAlbum(post: { items: number; ageLocked?: true }): boolean {
  return post.items > 1 && !post.ageLocked;
}

/** Whether a kept album is still good to show at `now`. */
export function albumFresh(kept: { expiresAt: string } | undefined, now: number): boolean {
  if (!kept) return false;
  const until = Date.parse(kept.expiresAt);
  return Number.isFinite(until) && until - ALBUM_SLACK_MS > now;
}

/** The slide a horizontal offset lands on, kept inside the album. */
export function slideAt(offsetX: number, width: number, count: number): number {
  if (!(width > 0) || count <= 0) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(offsetX / width)));
}
