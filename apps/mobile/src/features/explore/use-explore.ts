/**
 * Explore 2.0's data. Every section reads an existing endpoint:
 *  - trending and "this week" videos: /api/explore (hot score; kind=video; window=week),
 *  - topics: /api/explore/topics (real post counts),
 *  - creators and people: /api/people/suggestions (all · creators · nearby · mutual · verified),
 *  - more videos, Videos and Following: the paged app feed (/api/v1/app/feed, format=reel), de-duplicated.
 * A section with nothing real to show is left out or says so; nothing is invented. The For You sections are kept per
 * member for the visit, so coming back to Explore shows them at once while they refresh.
 */
import type { ExploreTopic, FeedItem, PersonCard, SuggestionFilter } from "@frenzsave/sdk";
import { useEffect, useState } from "react";

import { statesFrom, type FriendStates } from "@/features/explore/friend-state";
import { messageFor } from "@/features/explore/PeopleParts";
import { getApi } from "@/lib/api";

import { appendUnique, fromFeedItem, videosOf, type DiscoverVideo, type ExploreCategory } from "./discover";

export interface ForYou {
  key: string;
  featured: DiscoverVideo | null;
  trending: DiscoverVideo[];
  /** The week's videos by hot score; when the week has too few, `weekFallback` says the rail shows trending instead. */
  week: DiscoverVideo[];
  weekFallback: boolean;
  topics: ExploreTopic[];
  recommended: PersonCard[];
  creators: PersonCard[];
  nearby: PersonCard[];
  states: FriendStates;
  error: string | null;
}

const EMPTY_FRIENDS = { friends: [], incoming: [], outgoing: [] };
const forYouCache = new Map<string, ForYou>();

/** For You's sections. */
export function useForYou(userKey: string, signedIn: boolean, selfId: string | null, nonce: number) {
  const key = `${userKey}|${nonce}`;
  const [data, setData] = useState<ForYou | null>(() => forYouCache.get(userKey) ?? null);

  useEffect(() => {
    let live = true;
    const api = getApi();
    const people = (filter: SuggestionFilter, n: number) => (signedIn ? api.peopleSuggestions(n, undefined, filter) : Promise.resolve([] as PersonCard[]));
    Promise.allSettled([
      api.explore(undefined, { sort: "trending", kind: "video", limit: 24 }),
      api.explore(undefined, { sort: "trending", kind: "video", window: "week", limit: 16 }),
      api.exploreTopics(10),
      people("all", 16),
      people("creators", 16),
      people("nearby", 12),
      signedIn ? api.friends() : Promise.resolve(EMPTY_FRIENDS),
    ]).then(([tr, wk, tp, rec, cr, nb, fr]) => {
      if (!live) return;
      const trendingAll = tr.status === "fulfilled" ? videosOf(tr.value) : [];
      const featured = trendingAll[0] ?? null;
      const trending = trendingAll.slice(1, 9);
      const shown = new Set(trendingAll.slice(0, 9).map((v) => v.id));
      // "Popular this week": the week's own ranking, minus what Trending already shows; too few → the rest of trending.
      const weekVideos = (wk.status === "fulfilled" ? videosOf(wk.value) : []).filter((v) => !shown.has(v.id));
      const weekFallback = weekVideos.length < 3;
      const week = weekFallback ? trendingAll.slice(9, 21) : weekVideos.slice(0, 12);
      const recommended = rec.status === "fulfilled" ? rec.value : [];
      const recIds = new Set(recommended.map((p) => p.id));
      // Creators to watch never repeats someone already in Recommended.
      const creators = (cr.status === "fulfilled" ? cr.value : []).filter((p) => !recIds.has(p.id)).slice(0, 12);
      const failed = [tr, tp, rec].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
      const next: ForYou = {
        key,
        featured,
        trending,
        week,
        weekFallback,
        topics: tp.status === "fulfilled" ? tp.value.filter((t) => t.postCount > 0) : [],
        recommended,
        creators,
        nearby: nb.status === "fulfilled" ? nb.value : [],
        states: statesFrom(fr.status === "fulfilled" ? fr.value : EMPTY_FRIENDS, selfId),
        error: failed && !trendingAll.length ? messageFor(failed.reason) : null,
      };
      forYouCache.set(userKey, next);
      setData(next);
    });
    return () => {
      live = false;
    };
  }, [key, userKey, signedIn, selfId]);

  return { data, loading: data?.key !== key };
}

type ListState = { key: string; items: DiscoverVideo[]; cursor: string | null; done: boolean; error: string | null; note: string | null };

/**
 * A category's video list, paged: For You's "More to discover", Videos (newest first, then the feed), Popular (the
 * week's top videos, else trending, one page), Following (videos from people you follow). `exclude` keeps out what
 * the sections above already show.
 */
export function useVideoList(category: ExploreCategory, userKey: string, nonce: number, exclude: ReadonlySet<string>, enabled = true) {
  const key = `${category}|${userKey}|${nonce}`;
  const [state, setState] = useState<ListState | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const feedSort = category === "following" ? "following" : "for_you";
  const paged = category !== "popular" && category !== "people";

  useEffect(() => {
    if (!enabled || category === "people") return;
    let live = true;
    const api = getApi();
    const first = async (): Promise<ListState> => {
      if (category === "popular") {
        const week = videosOf(await api.explore(undefined, { sort: "trending", kind: "video", window: "week", limit: 48 }));
        if (week.length >= 4) return { key, items: week, cursor: null, done: true, error: null, note: "The most watched and liked videos posted this week." };
        const trending = videosOf(await api.explore(undefined, { sort: "trending", kind: "video", limit: 48 }));
        return { key, items: appendUnique(week, trending), cursor: null, done: true, error: null, note: "Not many new videos this week yet, so these are trending overall." };
      }
      const head = category === "videos" ? videosOf(await api.explore(undefined, { sort: "recent", kind: "video", limit: 24 })) : [];
      const page = await api.feed({ sort: feedSort, format: "reel", limit: 12 });
      const items = appendUnique(head, page.items.map(fromFeedItem), exclude);
      return { key, items, cursor: page.nextCursor, done: !page.nextCursor, error: null, note: null };
    };
    first().then(
      (s) => live && setState(s),
      (e: unknown) => live && setState({ key, items: [], cursor: null, done: true, error: messageFor(e), note: null }),
    );
    return () => {
      live = false;
    };
    // `exclude` is read once per load: the sections above settle before the list is asked for
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  const current = state?.key === key ? state : null;

  const loadMore = async () => {
    if (!paged || !current || current.done || !current.cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await getApi().feed({ sort: feedSort, format: "reel", limit: 12, cursor: current.cursor });
      setState((s) => (s && s.key === key ? { ...s, items: appendUnique(s.items, page.items.map((i: FeedItem) => fromFeedItem(i)), exclude), cursor: page.nextCursor, done: !page.nextCursor } : s));
    } catch {
      /* the next scroll to the end tries again */
    } finally {
      setLoadingMore(false);
    }
  };

  return { list: current, loading: enabled && category !== "people" && !current, loadingMore, loadMore };
}

/** The People category: suggestions under one filter at a time. */
export function usePeople(filter: SuggestionFilter, signedIn: boolean, selfId: string | null, nonce: number) {
  const key = `${filter}|${selfId ?? "anon"}|${nonce}`;
  const [state, setState] = useState<{ key: string; people: PersonCard[]; states: FriendStates; error: string | null } | null>(null);
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    const api = getApi();
    Promise.allSettled([api.peopleSuggestions(30, undefined, filter), api.friends()]).then(([p, f]) => {
      if (!live) return;
      setState({ key, people: p.status === "fulfilled" ? p.value : [], states: statesFrom(f.status === "fulfilled" ? f.value : EMPTY_FRIENDS, selfId), error: p.status === "rejected" ? messageFor(p.reason) : null });
    });
    return () => {
      live = false;
    };
  }, [key, filter, signedIn, selfId]);
  return { data: state?.key === key ? state : null };
}
