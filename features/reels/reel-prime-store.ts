/**
 * The primed-item store and deck warmer for the in-place Reels deck (reel-open-store.ts opens it).
 *
 * Its OWN module so a video tile (features/search/video-tile.tsx, on the Download page too) never ships it: only
 * the grids that warm (features/reels/warm-reels.ts) and the host (in-place-reel-host.tsx) import this.
 */
import type { FeedItem } from "@/lib/social/home-feed";

/*
  ── INSTANT OPEN (owner, 2026-11-02: "videos in discovery should play instantly like the history page … I don't want
  any loading of videos in discovery page at all") ──────────────────────────────────────────────────────────────────
  The host used to fetch the tapped item AFTER the tap (black screen, then a spinner). A grid now primes its items
  ahead of time — one at a time, top first, after the page has loaded (features/reels/warm-reels.ts) — and the host
  opens a primed item with no request at all. The deck's own code is warmed once the same way.
*/
const primed = new Map<string, FeedItem>();
/** Bounded: a long session browsing grids never grows this without end. */
const PRIMED_MAX = 60;

export function primeReelItem(item: FeedItem): void {
  primed.delete(item.id);
  primed.set(item.id, item);
  while (primed.size > PRIMED_MAX) primed.delete(primed.keys().next().value as string);
}
export function primedReelItem(id: string): FeedItem | null {
  return primed.get(id) ?? null;
}
export function isReelPrimed(id: string): boolean {
  return primed.has(id);
}

let deckWarmer: (() => void) | null = null;
/** The host registers how to load the deck's code ahead of a tap. */
export function setDeckWarmer(fn: () => void): () => void {
  deckWarmer = fn;
  return () => {
    if (deckWarmer === fn) deckWarmer = null;
  };
}
export function warmReelDeck(): void {
  deckWarmer?.();
}
