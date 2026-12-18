import { FrenzsaveError, type FeedItem, type FeedSort } from "@frenzsave/sdk";
import { useEffect, useState } from "react";

import { getApi } from "@/lib/api";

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
}

/**
 * The home feed from GET /api/v1/app/feed (the native contract), page by page.
 * Each load is keyed by (sort, session, refresh count); state only changes when
 * a response arrives, so a stale response can never overwrite a newer one.
 */
export function useFeed(sort: FeedSort, sessionKey: string | null, opts: { format?: "feed" | "reel"; type?: "ai_video" } = {}) {
  const [nonce, setNonce] = useState(0);
  const [seed, setSeed] = useState(newFeedSeed);
  const format = opts.format ?? "feed";
  const type = opts.type;
  // The surface (feed / reels / AI reels) is part of the sort slot of the key, so switching tabs never shows another tab's list.
  const surface = `${sort}:${format}:${type ?? "all"}`;
  const key = `${surface}|${sessionKey ?? "anon"}|${nonce}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let live = true;
    getApi()
      .feed({ sort, limit: 12, format, type, seed })
      .then(
        (page) => live && setLoaded({ key, items: page.items, cursor: page.nextCursor, error: null }),
        (e: unknown) => live && setLoaded((prev) => ({ key, items: prev?.key.startsWith(`${surface}|`) ? prev.items : [], cursor: null, error: messageFor(e) })),
      );
    return () => {
      live = false;
    };
    // the seed changes only together with the key (refresh), never on its own
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, sort, format, type, surface]);

  const current = loaded?.key === key ? loaded : null;
  // A refresh keeps showing the last list (same sort and session) while the new one loads.
  const sameFeed = loaded && loaded.key.split("|").slice(0, 2).join("|") === key.split("|").slice(0, 2).join("|");
  const items = current?.items ?? (sameFeed ? loaded.items : []);
  const status: FeedStatus = current ? (current.error && current.items.length === 0 ? "error" : "ready") : sameFeed && nonce > 0 ? "refreshing" : "loading";

  async function loadMore() {
    if (loadingMore || !current?.cursor || current.error) return;
    setLoadingMore(true);
    try {
      const page = await getApi().feed({ sort, cursor: current.cursor, limit: 12, format, type, seed });
      setLoaded((prev) => (prev && prev.key === key ? { ...prev, items: mergePage(prev.items, page.items), cursor: page.nextCursor } : prev));
    } catch {
      /* a failed next page leaves what's shown; scrolling again retries */
    } finally {
      setLoadingMore(false);
    }
  }

  function patch(item: FeedItem) {
    setLoaded((prev) => (prev ? { ...prev, items: replaceItem(prev.items, item) } : prev));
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
    setLoaded((prev) => (prev ? { ...prev, items: f(prev.items) } : prev));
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
