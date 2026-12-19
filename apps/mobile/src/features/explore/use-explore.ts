/**
 * Explore 2.0's data. Every section reads an existing endpoint:
 *  - trending and "this week" videos: /api/explore (hot score; kind=video; window=week),
 *  - topics: /api/explore/topics (real post counts),
 *  - creators and people: /api/people/suggestions (all · creators · nearby · mutual · verified),
 *  - more videos, Videos and Following: the paged app feed (/api/v1/app/feed, format=reel), de-duplicated.
 * A section with nothing real to show is left out or says so; nothing is invented. The For You sections are kept per
 * member for the visit, so coming back to Explore shows them at once while they refresh.
 */
import type { ExploreTopic, FeedItem, PersonCard, StoryRing, SuggestionFilter } from "@frenzsave/sdk";
import { useEffect, useMemo, useState } from "react";
import { Image } from "react-native";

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
  /** Trending's fresh slots after the ranking was seen: videos from people outside the member's circle (circle=new). */
  pool: DiscoverVideo[];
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
      // owner 2026-12-19: once the ranking was seen, Trending's slots show people outside your circle
      signedIn ? api.explore(undefined, { sort: "trending", kind: "video", circle: "new", limit: 30 }) : Promise.resolve([]),
    ]).then(([tr, wk, tp, rec, cr, nb, fr, nw]) => {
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
        // signed out there is no circle: the rest of the trending list
        pool: signedIn ? (nw.status === "fulfilled" ? videosOf(nw.value) : []) : trendingAll.slice(9),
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

type ListState = { key: string; items: DiscoverVideo[]; page: number; cursor: string | null; done: boolean; error: string | null; note: string | null };

/** Discovery lists read this many videos a page (the server's /api/explore window). */
const PAGE = 24;

/*
 * Every tab warms at once (owner 2026-12-19: "tabs on the explore page shouldn't delay before opening, all tabs should
 * warm up immediately the explore page opens"). Each tab's first page lives here for the visit, keyed by member and
 * refresh: switching tabs draws what is already here, and a request already on its way is shared, never repeated.
 */
const tabCache = new Map<string, ListState>();
const tabInflight = new Map<string, Promise<ListState>>();
const tabKey = (category: ExploreCategory, userKey: string, nonce: number) => `${category}|${userKey}|${nonce}`;

/**
 * Where each tab's videos come from. Discovery (For You's grid, Videos, Popular) is people outside your follows and
 * friends — new people (owner 2026-12-19: "other tab should be people outside their following friend and all, new
 * people around them"); Following is the people you follow.
 */
async function firstPage(category: ExploreCategory, key: string): Promise<ListState> {
  const api = getApi();
  if (category === "popular") {
    const week = videosOf(await api.explore(undefined, { sort: "trending", kind: "video", window: "week", limit: 48, circle: "new" }));
    if (week.length >= 4) return { key, items: week, page: 0, cursor: null, done: true, error: null, note: "The most watched and liked videos posted this week, from people you don't follow yet." };
    const trending = videosOf(await api.explore(undefined, { sort: "trending", kind: "video", limit: 48, circle: "new" }));
    return { key, items: appendUnique(week, trending), page: 0, cursor: null, done: true, error: null, note: "Not many new videos this week yet, so these are trending overall." };
  }
  if (category === "following") {
    const page = await api.feed({ sort: "following", format: "reel", limit: 12 });
    return { key, items: appendUnique([], page.items.map(fromFeedItem)), page: 0, cursor: page.nextCursor, done: !page.nextCursor, error: null, note: null };
  }
  const items = videosOf(await api.explore(undefined, { sort: category === "videos" ? "recent" : "trending", kind: "video", limit: PAGE, circle: "new" }));
  return { key, items, page: 0, cursor: null, done: items.length === 0, error: null, note: null };
}

/** Start (or join) a tab's first page; it lands in the cache for whoever shows it. */
export function prefetchTab(category: ExploreCategory, userKey: string, nonce: number): Promise<ListState> | null {
  if (category === "people") return null;
  const key = tabKey(category, userKey, nonce);
  const done = tabCache.get(key);
  if (done) return Promise.resolve(done);
  const going = tabInflight.get(key);
  if (going) return going;
  const p = firstPage(category, key)
    .catch((e: unknown): ListState => ({ key, items: [], page: 0, cursor: null, done: true, error: messageFor(e), note: null }))
    .then((s) => {
      if (!s.error) tabCache.set(key, s);
      tabInflight.delete(key);
      // the first covers download now, so a tab opens on pictures, not grey boxes
      for (const v of s.items.slice(0, 8)) if (v.thumbnailUrl && !v.covered) void Image.prefetch(v.thumbnailUrl).catch(() => false);
      return s;
    });
  tabInflight.set(key, p);
  return p;
}

/**
 * A category's video list, paged. `exclude` keeps out what the sections above already show (For You); it is applied
 * as the list is drawn, so the cached page never depends on it.
 */
export function useVideoList(category: ExploreCategory, userKey: string, nonce: number, exclude: ReadonlySet<string>, enabled = true) {
  const key = tabKey(category, userKey, nonce);
  const [state, setState] = useState<ListState | null>(() => tabCache.get(key) ?? null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    if (!enabled || category === "people") return;
    if (tabCache.has(key)) return; // drawn from the cache directly (see `current`)
    let live = true;
    void prefetchTab(category, userKey, nonce)?.then((s) => live && setState(s));
    return () => {
      live = false;
    };
  }, [key, enabled, category, userKey, nonce]);

  const current = state?.key === key ? state : (tabCache.get(key) ?? null);
  const list = useMemo(() => (current && exclude.size ? { ...current, items: current.items.filter((v) => !exclude.has(v.id)) } : current), [current, exclude]);

  const loadMore = async () => {
    if (!current || current.done || loadingMore || category === "popular" || category === "people") return;
    setLoadingMore(true);
    try {
      const api = getApi();
      let next: ListState;
      if (category === "following") {
        if (!current.cursor) return;
        const page = await api.feed({ sort: "following", format: "reel", limit: 12, cursor: current.cursor });
        next = { ...current, items: appendUnique(current.items, page.items.map((i: FeedItem) => fromFeedItem(i))), cursor: page.nextCursor, done: !page.nextCursor };
      } else {
        const page = current.page + 1;
        const more = videosOf(await api.explore(undefined, { sort: category === "videos" ? "recent" : "trending", kind: "video", limit: PAGE, circle: "new", page }));
        const items = appendUnique(current.items, more);
        next = { ...current, items, page, done: more.length === 0 || page >= 20 };
      }
      tabCache.set(key, next);
      setState(next);
    } catch {
      /* the next scroll to the end tries again */
    } finally {
      setLoadingMore(false);
    }
  };

  return { list, loading: enabled && category !== "people" && !current, loadingMore, loadMore };
}

type PeopleState = { key: string; people: PersonCard[]; states: FriendStates; error: string | null };
const peopleCache = new Map<string, PeopleState>();
const peopleInflight = new Map<string, Promise<PeopleState>>();

/** Start (or join) the People tab's suggestions for a filter — warmed with the other tabs as Explore opens. */
export function prefetchPeople(filter: SuggestionFilter, selfId: string | null, nonce: number): Promise<PeopleState> {
  const key = `${filter}|${selfId ?? "anon"}|${nonce}`;
  const done = peopleCache.get(key);
  if (done) return Promise.resolve(done);
  const going = peopleInflight.get(key);
  if (going) return going;
  const api = getApi();
  const p = Promise.allSettled([api.peopleSuggestions(30, undefined, filter), api.friends()]).then(([pp, f]) => {
    const s: PeopleState = { key, people: pp.status === "fulfilled" ? pp.value : [], states: statesFrom(f.status === "fulfilled" ? f.value : EMPTY_FRIENDS, selfId), error: pp.status === "rejected" ? messageFor(pp.reason) : null };
    if (!s.error) peopleCache.set(key, s);
    peopleInflight.delete(key);
    return s;
  });
  peopleInflight.set(key, p);
  return p;
}

/** The People category: suggestions under one filter at a time. */
export function usePeople(filter: SuggestionFilter, signedIn: boolean, selfId: string | null, nonce: number) {
  const key = `${filter}|${selfId ?? "anon"}|${nonce}`;
  const [state, setState] = useState<PeopleState | null>(() => peopleCache.get(key) ?? null);
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    void prefetchPeople(filter, selfId, nonce).then((s) => live && setState(s));
    return () => {
      live = false;
    };
  }, [key, filter, signedIn, selfId, nonce]);
  return { data: state?.key === key ? state : (peopleCache.get(key) ?? null) };
}

/* ── Stories from people you follow who don't follow you back (GET /api/stories?scope=creators) ── */

const creatorsCache = new Map<string, StoryRing[]>();
const creatorsInflight = new Map<string, Promise<StoryRing[]>>();

export function prefetchCreatorStories(selfId: string | null, nonce: number): Promise<StoryRing[]> {
  const key = `${selfId ?? "anon"}|${nonce}`;
  const done = creatorsCache.get(key);
  if (done) return Promise.resolve(done);
  const going = creatorsInflight.get(key);
  if (going) return going;
  const p = getApi()
    .storyRings("creators")
    .then(
      (rings) => {
        const mine = rings.filter((r) => r.userId !== selfId && r.stories.length > 0);
        creatorsCache.set(key, mine);
        for (const r of mine.slice(0, 6)) {
          const s = r.stories.find((x) => !x.seen) ?? r.stories[0];
          const cover = s?.thumbnailUrl ?? (s?.mediaKind === "image" ? s.mediaUrl : null);
          if (cover) void Image.prefetch(cover).catch(() => false);
        }
        return mine;
      },
      () => [] as StoryRing[],
    )
    .finally(() => creatorsInflight.delete(key));
  creatorsInflight.set(key, p);
  return p;
}

export function useCreatorStories(signedIn: boolean, selfId: string | null, nonce: number): StoryRing[] {
  const key = `${selfId ?? "anon"}|${nonce}`;
  const [state, setState] = useState<{ key: string; rings: StoryRing[] } | null>(() => (creatorsCache.has(key) ? { key, rings: creatorsCache.get(key)! } : null));
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    void prefetchCreatorStories(selfId, nonce).then((rings) => live && setState({ key, rings }));
    return () => {
      live = false;
    };
  }, [key, signedIn, selfId, nonce]);
  if (!signedIn) return [];
  return state?.key === key ? state.rings : (creatorsCache.get(key) ?? []);
}
