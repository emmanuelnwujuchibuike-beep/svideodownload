/**
 * Each feed tab's list, kept for the life of the app (owner 2026-12-18: "For You, Following, Reels shouldn't load
 * on every entry"). Switching back to a tab, or opening Reels again, shows the list you left at once — no spinner,
 * no new arrangement — and only pull-to-refresh (or a list older than FEED_FRESH_MS) fetches a new one. Keyed by
 * the tab and the signed-in member, so one person's list is never shown to another.
 */
import type { FeedItem } from "@frenzsave/sdk";

export type CachedFeed = { items: FeedItem[]; cursor: string | null; seed: string; at: number };

/** A tab's list is shown as it was for this long; after that, opening it fetches a fresh one. */
export const FEED_FRESH_MS = 15 * 60_000;
/** At most this many tabs × members are kept, and this many posts per tab. */
export const FEED_CACHE_TABS = 8;
export const FEED_CACHE_ITEMS = 120;

const cache = new Map<string, CachedFeed>();

/** A list for this tab, if it's fresh enough to show as it is. */
export function cachedFeed(base: string, now = Date.now()): CachedFeed | null {
  const c = cache.get(base);
  return c && now - c.at < FEED_FRESH_MS ? c : null;
}

/** A tab's last list at any age: shown while a fresh one loads, instead of an empty page and a spinner. */
export function lastFeed(base: string): CachedFeed | null {
  return cache.get(base) ?? null;
}

export function keepFeed(base: string, feed: CachedFeed): void {
  cache.delete(base); // re-inserted last: the newest stays, the oldest goes first
  cache.set(base, { ...feed, items: feed.items.slice(0, FEED_CACHE_ITEMS) });
  while (cache.size > FEED_CACHE_TABS) cache.delete(cache.keys().next().value as string);
}

/** Sign-out and tests: forget every list. */
export function clearFeedCache(): void {
  cache.clear();
}
