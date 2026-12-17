import { FrenzsaveError, type FeedItem, type FeedSort } from "@frenzsave/sdk";
import { useEffect, useState } from "react";

import { getApi } from "@/lib/api";

import { mergePage, replaceItem, toggled, type Reaction } from "./feed-state";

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
      .feed({ sort, limit: 12, format, type })
      .then(
        (page) => live && setLoaded({ key, items: page.items, cursor: page.nextCursor, error: null }),
        (e: unknown) => live && setLoaded((prev) => ({ key, items: prev?.key.startsWith(`${surface}|`) ? prev.items : [], cursor: null, error: messageFor(e) })),
      );
    return () => {
      live = false;
    };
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
      const page = await getApi().feed({ sort, cursor: current.cursor, limit: 12, format, type });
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

  return {
    items,
    status,
    error: current?.error ?? null,
    loadingMore,
    hasMore: !!current?.cursor,
    refresh: () => setNonce((n) => n + 1),
    loadMore,
    react,
  };
}
