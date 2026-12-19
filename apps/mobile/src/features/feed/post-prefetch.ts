/**
 * A post opened from a grid starts loading on finger-down (owner 2026-12-19: "clicking on someone's video in the profile
 * grid delays before playing — it shows the image and takes long"). The tap's ~100–200 ms and the screen transition
 * overlap the request, and the post page takes the request already in flight instead of starting a second one.
 * Kept briefly (one minute) and only a few at a time: a stale post is never shown, a fresh load replaces it.
 */
import type { FeedItem } from "@frenzsave/sdk";

export const POST_PREFETCH_MS = 60_000;
export const POST_PREFETCH_MAX = 12;

type Entry = { at: number; p: Promise<FeedItem> };
const inflight = new Map<string, Entry>();

/** Start loading a post (once). `load` is the API call; the caller passes it so this file stays testable. */
export function prefetchPost(id: string, load: (id: string) => Promise<FeedItem>, now = Date.now()): void {
  const e = inflight.get(id);
  if (e && now - e.at < POST_PREFETCH_MS) return;
  const p = load(id);
  p.catch(() => inflight.delete(id));
  inflight.set(id, { at: now, p });
  while (inflight.size > POST_PREFETCH_MAX) inflight.delete(inflight.keys().next().value as string);
}

/** The request started for this post, if fresh. It is handed over once: a reload asks the server again. */
export function takePrefetchedPost(id: string, now = Date.now()): Promise<FeedItem> | null {
  const e = inflight.get(id);
  inflight.delete(id);
  return e && now - e.at < POST_PREFETCH_MS ? e.p : null;
}
