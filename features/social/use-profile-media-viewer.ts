"use client";

import { useCallback, useRef, useState } from "react";

import { primedReelItem, primeReelItem } from "@/features/reels/reel-prime-store";
import { keepReelItem, restoreFromDevice } from "@/features/reels/warm-reels";
import type { FeedItem } from "@/lib/social/home-feed";
import type { PostCard } from "@/lib/social/posts";

/**
 * Opens profile media in the REAL feed viewers instead of a bespoke player.
 *
 * Owner, 2026-08-24: "This video and image view in profile look too empty and
 * too hard for users to engage, I want all engagement should be on the screen
 * like a reels without needing to click on open post... all engagement, post
 * menu and all should display, including the clear screen button... Every media
 * should go to the next when slide down or up. Double tap center should wow...
 * double tap right should fast forward, while left for backward, and press hold
 * to full screen, tap once centre to pause."
 *
 * ── Every one of those already exists, in ReelsFeed ────────────────────────
 * The profile grid opened a bespoke `ProfileVideoPlayer` (deleted 2026-08-24) — a second, weaker player with
 * its own gesture handling, no engagement rail, and an "Open post" link
 * standing in for the interactions it could not offer. Meanwhile `ReelsFeed`
 * has the engagement rail, the wow burst, the comments sheet, the post menu,
 * clear-screen, vertical paging and the full double-tap/hold gesture model,
 * all of it already tuned over many rounds of this owner's feedback.
 *
 * So this does not reimplement any of that. It converts the tapped `PostCard`s
 * into `FeedItem`s — the shape the real viewers consume — and hands them over.
 * `components/social/post-grid.tsx` already does exactly this for Explore; the
 * profile was the one grid that never adopted it.
 *
 * ── Why the WHOLE set is fetched, not just the tapped item ─────────────────
 * "Every media should go to the next when slide down or up" is the requirement
 * that decides this. ReelsFeed pages through `initialItems`, so a single item
 * would open with full engagement but nothing to swipe to. The set is fetched
 * in parallel on an explicit tap and capped, so it is one bounded burst rather
 * than anything ambient.
 *
 * 🔴 The tapped item is resolved FIRST and separately. If it were part of the
 * same `Promise.all`, opening would wait for the slowest unrelated request in
 * the batch — a tap has to feel instant, and the neighbours are only needed by
 * the time someone swipes.
 */

/** Bounded so a profile with hundreds of posts cannot fan out on one tap. */
const MAX_PRELOAD = 24;

/**
 * The preload window is centred on the TAPPED tile, not on the start of the grid.
 *
 * Owner, 2026-09-03: "when I click on a media on the bottom in profile media
 * grid, it take me to the first one automatically and plays it."
 *
 * 🔴 That was this. The neighbour fetch was `posts.slice(0, MAX_PRELOAD)` — the
 * first 24 posts, from the top of the grid, whatever was tapped. On a profile
 * with more than 24 posts, tapping anything below the 24th produced an
 * `ordered` list that DID NOT CONTAIN THE TAPPED ITEM. Replacing `items` with
 * it left `startId` pointing at nothing, so the viewer fell back to the first
 * clip and played it — the wrong video, opened instantly, exactly as reported.
 *
 * It also meant those tiles had no neighbours to swipe to even when they did
 * open correctly, which is the other half of the same mistake.
 *
 * A window centred on the tap fixes both: the tapped item is in it by
 * construction, and there is something to swipe to in BOTH directions, which is
 * what "go to the next when slide down or up" actually asks for.
 */
function preloadWindow<T>(all: T[], tappedIndex: number): T[] {
  if (all.length <= MAX_PRELOAD) return all;
  const half = Math.floor(MAX_PRELOAD / 2);
  // Clamp so a tap near either end still gets a full window rather than a
  // truncated one — the last tile deserves as many neighbours as the middle.
  const start = Math.min(Math.max(0, tappedIndex - half), all.length - MAX_PRELOAD);
  return all.slice(start, start + MAX_PRELOAD);
}

/*
  ── NO REQUEST FOR A CLIP ALREADY SEEN (owner 2026-12-16: "profile videos always load each entry even if I have entered
  the video before") ─────────────────────────────────────────────────────────────────────────────────────────────────
  Every tap used to fetch /feed-item again. Now an item comes from memory (primed by the grid's warm-up or an earlier
  open), then from the device (10 minutes, warm-reels.ts), and only then from the network — and a fetched one is kept
  in both, so the next entry opens with no request at all.
*/
function knownItem(id: string): FeedItem | null {
  const hot = primedReelItem(id);
  if (hot) return hot;
  restoreFromDevice([id]);
  return primedReelItem(id);
}

async function toFeedItem(id: string): Promise<FeedItem | null> {
  const known = knownItem(id);
  if (known) return known;
  try {
    const res = await fetch(`/api/posts/${id}/feed-item`);
    if (!res.ok) return null;
    const json = await res.json();
    const item = (json.item as FeedItem) ?? null;
    if (item) {
      primeReelItem(item);
      keepReelItem(item);
    }
    return item;
  } catch {
    return null;
  }
}

/**
 * The tapped clip gets the connection to itself first (owner 2026-12-16: "they also load about 3 times before playing").
 * The neighbours used to fire ~23 requests the instant it opened, racing its first segments — it stalled, resumed and
 * stalled again. Now the known ones join at once (no request) and the rest follow one by one after this head start.
 */
export const NEIGHBOUR_HEAD_START_MS = 1500;

export function useProfileMediaViewer(posts: PostCard[]) {
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const [startId, setStartId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  /*
    🔴 NEVER HELD BY THE NEIGHBOURS (owner 2026-12-16: "the media freezes after first open … the second time I tap it
    doesn't respond to open until a long time"). The busy flag used to stay up until every neighbour had been fetched
    one by one, so a second tap was ignored for many seconds. It now drops the moment the viewer shows; the neighbours
    fill in on their own and stop as soon as the viewer closes or another tile opens (`openSeq`).
  */
  const busy = useRef(false);
  const openSeq = useRef(0);

  const open = useCallback(
    async (post: PostCard) => {
      if (busy.current) return;
      busy.current = true;
      const seq = ++openSeq.current;
      setLoadingId(post.id);
      let tapped: FeedItem | null = null;
      try {
        tapped = await toFeedItem(post.id);
      } finally {
        busy.current = false;
        setLoadingId(null);
      }
      if (seq !== openSeq.current) return;
      if (!tapped) {
        // Fall back to the real page rather than silently doing nothing — the same recovery PostGrid uses.
        window.location.href = `/p/${post.id}`;
        return;
      }

      /*
        🔴 THE CLIP ON SCREEN NEVER MOVES (owner 2026-12-16: "even the first open still loaded twice"). Every list swap
        that put clips BEFORE the playing one shifted its place in the deck and it started again. So the viewer opens
        with every clip already known (the grid's warm-up and earlier opens — no request), in grid order, and a clip
        fetched later is only ever added AFTER the one playing: its place never changes. Unknown clips before it are
        left out of this viewing (still one tap away in the grid).
      */
      const tappedIndex = Math.max(0, posts.findIndex((p) => p.id === post.id));
      // NOT named `window` — that shadows the global used above.
      const preloadSet = preloadWindow(posts, tappedIndex);
      const at = preloadSet.findIndex((p) => p.id === tapped!.id);
      const byId = new Map<string, FeedItem>([[tapped.id, tapped]]);
      for (const p of preloadSet) {
        const k = p.id === tapped.id ? null : knownItem(p.id);
        if (k) byId.set(k.id, k);
      }
      const before = preloadSet.slice(0, Math.max(0, at)).map((p) => byId.get(p.id)).filter((it): it is FeedItem => !!it);
      const after = () => preloadSet.slice(at + 1).map((p) => byId.get(p.id)).filter((it): it is FeedItem => !!it);
      setItems([...before, tapped, ...after()]);
      setStartId(post.id);

      // the clips after it that aren't known yet: after the tapped clip's head start, one at a time, one list update
      const missing = preloadSet.slice(at + 1).filter((p) => !byId.has(p.id));
      if (!missing.length) return;
      await new Promise((r) => setTimeout(r, NEIGHBOUR_HEAD_START_MS));
      for (const p of missing) {
        if (seq !== openSeq.current) return;
        const it = await toFeedItem(p.id);
        if (it) byId.set(it.id, it);
      }
      if (seq !== openSeq.current) return;
      setItems([...before, tapped, ...after()]);
    },
    [posts],
  );

  const close = useCallback(() => {
    // a neighbour fill still running for this open stops here
    openSeq.current++;
    setItems(null);
    setStartId(null);
  }, []);

  const current = items && startId ? items.find((i) => i.id === startId) : null;

  return {
    items,
    startId,
    loadingId,
    open,
    close,
    /** True when the tapped media is a video — decides which viewer opens. */
    isVideo: !!current && current.mediaKind === "video",
    /** Albums and single photos both belong in the image viewer. */
    isImage:
      !!current &&
      current.mediaKind !== "video" &&
      ((current.mediaItems?.length ?? 0) > 1 || current.mediaKind === "image"),
  };
}
