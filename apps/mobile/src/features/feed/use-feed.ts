import { FrenzsaveError, type FeedItem, type FeedSort } from "@frenzsave/sdk";
import { useEffect, useState } from "react";

import { getApi } from "@/lib/api";

import { cachedFeed, keepFeed, lastFeed } from "./feed-cache";
import { mergePage, replaceItem, toggled, withEmotion, withFollow, without, withRepost, newFeedSeed, type Reaction } from "./feed-state";

export type FeedStatus = "loading" | "ready" | "refreshing" | "error";

function messageFor(e: unknown): string {
  const code = e instanceof FrenzsaveError ? e.code : "internal";
  if (code === "network") return "You're offline. Pull down to try again.";
  if (code === "timeout") return "Frenz took too long to answer. Pull down to try again.";
  if (code === "unauthorized") return "Sign in to see posts from people you follow.";
  return "The feed couldn't load. Pull down to try again.";
}

interface Loaded {
  key: string;
  items: FeedItem[];
  cursor: string | null;
  error: string | null;
  /** The arrangement this list was fetched with (its next pages use the same). */
  seed: string;
  /** When it was fetched (patches don't change it). */
  at: number;
}

/**
 * The home feed from GET /api/v1/app/feed (the native contract), page by page.
 * Each load is keyed by (sort, session, refresh count); state only changes when
 * a response arrives, so a stale response can never overwrite a newer one.
 */
export function useFeed(sort: FeedSort, sessionKey: string | null, opts: { format?: "feed" | "reel"; type?: "ai_video"; wait?: boolean } = {}) {
  const [nonce, setNonce] = useState(0);
  const [seed, setSeed] = useState(newFeedSeed);
  const format = opts.format ?? "feed";
  const type = opts.type;
  // The surface (feed / reels / AI reels) is part of the sort slot of the key, so switching tabs never shows another tab's list.
  const surface = `${sort}:${format}:${type ?? "all"}`;
  const base = `${surface}|${sessionKey ?? "anon"}`;
  const key = `${base}|${nonce}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // the key a pull-to-refresh asked for: that one is always fetched, never taken from the kept list
  const [forced, setForced] = useState<string | null>(null);
  const kept = forced === key ? null : cachedFeed(base);

  useEffect(() => {
    // the tab's kept list: shown as it is, nothing fetched (feed-cache.ts)
    // `wait`: the saved sign-in or the saved lists aren't read yet — fetching now would load the anon feed and then
    // the real one (the double load on opening)
    if (kept || opts.wait) return;
    let live = true;
    getApi()
      .feed({ sort, limit: 12, format, type, seed })
      .then(
        (page) => live && setLoaded({ key, items: page.items, cursor: page.nextCursor, error: null, seed, at: Date.now() }),
        (e: unknown) => live && setLoaded((prev) => ({ key, items: prev?.key.startsWith(`${surface}|`) ? prev.items : [], cursor: null, error: messageFor(e), seed, at: 0 })),
      );
    return () => {
      live = false;
    };
    // the seed changes only together with the key (refresh), never on its own; `kept` is read for this key only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, sort, format, type, surface, opts.wait]);

  // every change to a fetched list (a new page, a like, a hidden post) is kept for the next visit
  useEffect(() => {
    if (loaded && !loaded.error && loaded.at > 0) keepFeed(loaded.key.split("|").slice(0, 2).join("|"), { items: loaded.items, cursor: loaded.cursor, seed: loaded.seed, at: loaded.at });
  }, [loaded]);

  // a kept list shows on the very first render of the tab, so there's never a spinner frame before it
  const current: Loaded | null = loaded?.key === key ? loaded : kept ? { key, items: kept.items, cursor: kept.cursor, error: null, seed: kept.seed, at: kept.at } : null;
  /** Change the list on screen — the fetched one, or the kept one this tab opened with. */
  const edit = (f: (l: Loaded) => Loaded) => setLoaded((prev) => {
    const on = prev && prev.key === key ? prev : current;
    return on ? f(on) : prev;
  });
  // A refresh keeps showing the last list (same tab and session) while the new one loads; so does a tab whose kept
  // list has gone stale. Only a tab never seen before starts empty with the spinner.
  const sameFeed = loaded && loaded.key.split("|").slice(0, 2).join("|") === base;
  const shown = current?.items ?? (sameFeed ? loaded.items : (lastFeed(base)?.items ?? []));
  const items = shown;
  const status: FeedStatus = current ? (current.error && current.items.length === 0 ? "error" : "ready") : shown.length ? "refreshing" : "loading";

  async function loadMore() {
    if (loadingMore || !current?.cursor || current.error) return;
    setLoadingMore(true);
    try {
      const page = await getApi().feed({ sort, cursor: current.cursor, limit: 12, format, type, seed: current.seed });
      edit((l) => ({ ...l, items: mergePage(l.items, page.items), cursor: page.nextCursor }));
    } catch {
      /* a failed next page leaves what's shown; scrolling again retries */
    } finally {
      setLoadingMore(false);
    }
  }

  function patch(item: FeedItem) {
    edit((l) => ({ ...l, items: replaceItem(l.items, item) }));
  }

  /** Optimistic like/save: flip now, undo if the server refuses. */
  async function react(item: FeedItem, type: Reaction): Promise<boolean> {
    const next = toggled(item, type);
    patch(next);
    const on = type === "like" ? next.viewerLiked : next.viewerSaved;
    try {
      if (type === "like") await getApi().like(item.id, on);
      else await getApi().save(item.id, on);
      return true;
    } catch {
      patch(item);
      return false;
    }
  }

  function setItems(f: (items: FeedItem[]) => FeedItem[]) {
    edit((l) => ({ ...l, items: f(l.items) }));
  }

  /** Wow with a flavour (long-press the heart): optimistic, undone if refused. */
  async function wow(item: FeedItem, emotion: string | null): Promise<boolean> {
    patch(withEmotion(item, emotion));
    try {
      await getApi().like(item.id, true, emotion as Parameters<ReturnType<typeof getApi>["like"]>[2]);
      return true;
    } catch {
      patch(item);
      return false;
    }
  }

  async function repost(item: FeedItem): Promise<boolean> {
    const on = !item.viewerReposted;
    patch(withRepost(item, on));
    try {
      if (on) await getApi().repost(item.id);
      else await getApi().unrepost(item.id);
      return true;
    } catch {
      patch(item);
      return false;
    }
  }

  async function follow(item: FeedItem): Promise<boolean> {
    const on = !item.isFollowing;
    setItems((list) => withFollow(list, item.publisher.id, on));
    try {
      await getApi().follow(item.publisher.id, on);
      return true;
    } catch {
      setItems((list) => withFollow(list, item.publisher.id, !on));
      return false;
    }
  }

  /** Hide this post / Not interested: off this list now (local, like the website). */
  function hide(item: FeedItem) {
    setItems((list) => without(list, { postId: item.id }));
  }

  /** Mute the creator: every post of theirs leaves the list, and the server keeps them out of the feed. */
  async function mute(item: FeedItem): Promise<boolean> {
    try {
      await getApi().muteCreator(item.publisher.id, true);
      setItems((list) => without(list, { publisherId: item.publisher.id }));
      return true;
    } catch {
      return false;
    }
  }

  return {
    items,
    status,
    error: current?.error ?? null,
    loadingMore,
    hasMore: !!current?.cursor,
    /** Pull-to-refresh: a new arrangement, not the same list again. */
    refresh: () => {
      setSeed(newFeedSeed());
      setForced(`${base}|${nonce + 1}`);
      setNonce((n) => n + 1);
    },
    loadMore,
    react,
    wow,
    repost,
    follow,
    hide,
    mute,
    patch,
  };
}
