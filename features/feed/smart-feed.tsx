"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, ArrowUp, Clock, X, Compass } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import dynamic from "next/dynamic";
import { importWithRetry } from "@/lib/net/import-retry";

import { FrenzLogo } from "@/components/brand/frenz-logo";
import { lockTopbarVisible } from "@/features/app-shell/topbar-visibility";
import { FeedAdSlot } from "@/features/feed/feed-ad-slot";
import { HilltopFeedAd } from "@/features/feed/hilltop-feed-ad";
import { useHilltopFeedSlots } from "@/features/feed/use-hilltop-feed-slots";
import { FeedPostCard } from "@/features/feed/feed-post-card";
import { FeedSkeleton } from "@/features/feed/feed-skeleton";
import { ImageOpenFallback } from "@/features/feed/image-open-fallback";
import { FeedTopbarTabs, takeRequestedFeedTab } from "@/features/feed/feed-topbar-tabs";
import { savePlaybackPosition } from "@/lib/media/resume-positions";
import { FEED_TABS_SLOT_ID } from "@/features/feed/feed-tabs-slot";
import { FEED_AD_INTERVAL } from "@/lib/feed/ad-slots";
import { haptic } from "@/lib/motion/haptics";
import { acceptFeedItems, dedupeFeedItems, mediaIdentity, seenFromItems } from "@/lib/social/feed-dedupe";
import { hoistById, takeJustPublished } from "@/lib/social/just-published";
import type { FeedItem, HomeFeedSort } from "@/lib/social/home-feed";

// The full-screen overlays are interaction-only — code-split so the entire reels
// engine, post viewer and image viewer stay OUT of the initial /home bundle and
// load on first tap. `ssr: false` because they never render on the server.
const ReelsFeed = dynamic(() => importWithRetry(() => import("@/features/reels/reels-feed")).then((m) => m.ReelsFeed), {
  ssr: false,
  // Paint black instantly on first tap while the (cached-after) chunk loads.
  loading: () => <div className="fixed inset-0 z-[85] bg-black" aria-hidden />,
});
// Warms the reels chunk ahead of the actual tap so opening feels instant instead
// of showing that black loading frame — the exact same import `dynamic` uses, so
// once it resolves the browser's module cache already has it and mounting is
// synchronous. Safe to call repeatedly (the import is memoized by the runtime).
/** When Reels was last open inside the feed (tab memory; 0 = closed) — see `reel` in SmartFeed. */
let reelOpenAt = 0;
/** How long an open in-feed Reels is reopened on return, the same window as the feed's own continuity. */
const REEL_RETURN_MS = 30 * 60 * 1000;

/** The attribute every feed post carries — the reader's place is a post, not a pixel (lib/dom/scroll-anchor.ts). */
const FEED_POST_ATTR = "data-feed-post";
/** Just under the sticky top bar: the post crossing this line is "where the reader is". */
const ANCHOR_PROBE_Y = 72;
/** How long a return keeps the reader's post in place while the media above it lays out. */
const RESTORE_HOLD_MS = 2000;
/** The posts of ONE tab (the tab switch briefly shows two lists at once). */
const tabScope = (sort: HomeFeedSort): ParentNode => document.querySelector(`[data-feed-tab="${sort}"]`) ?? document;
/** The landing code, in its own chunk (the /home route weight is a ratchet) — warmed on the first scroll. */
const loadAnchorRestore = () => import("@/lib/dom/scroll-anchor-restore");

/*
  🔴 THE FEED HANDS ITS CLIP TO REELS AT THE TAP (owner 2026-10-31: "the very first video can still buffer before it
  plays … from tapping a video in the Feed"). The deck's own pause of the Feed came only after its first render, so
  the reel read no saved moment and started from 0 — on segments the Feed never fetched — while the Feed's clip kept
  streaming underneath. Now, at the tap: the exact second is saved (the reel seeks there on its first metadata, onto
  segments the Feed just downloaded) and the Feed's clip pauses, so the reel has the connection to itself.
*/
function handOffFeedVideo(id: string) {
  try {
    const v = document.querySelector<HTMLVideoElement>(`video[data-post-video="${CSS.escape(id)}"]`);
    if (!v) return;
    savePlaybackPosition(id, v.currentTime, v.duration);
    v.pause();
  } catch {
    /* never block the open */
  }
}

function preloadReelsFeed() {
  void import("@/features/reels/reels-feed");
}
// Same instant-paint fallback as ReelsFeed above — PostViewer (text/audio
// posts) has no single dominant photo to preview ahead of time, so a plain
// black frame (matching Reels, which nobody's complained about) is the right
// minimal fix here; ImageViewer gets a richer one below.
const PostViewer = dynamic(() => importWithRetry(() => import("@/features/feed/post-viewer")).then((m) => m.PostViewer), {
  ssr: false,
  loading: () => <div className="fixed inset-0 z-[85] bg-black" aria-hidden />,
});
const ImageViewer = dynamic(() => importWithRetry(() => import("@/features/feed/image-viewer")).then((m) => m.ImageViewer), { ssr: false });
// Same warm-up as `preloadReelsFeed`, for the two other viewer chunks — an
// image tap should open exactly as instantly as a video tap does, not stall
// on a first-time chunk fetch. Returns the underlying promise so callers can
// track resolution (see `viewerChunksReady` below), not just fire-and-forget.
function preloadPostViewers() {
  return Promise.all([import("@/features/feed/image-viewer"), import("@/features/feed/post-viewer")]);
}
import {
  type AwaySummary,
  balanceByKind,
  buildSmartStream,
  buildSparkDeck,
  summarizeAway,
} from "@/lib/social/smart-feed";
import { readReaderAnchor, type ScrollAnchor } from "@/lib/dom/scroll-anchor";
import { loadFeedContinuity, saveFeedContinuity } from "@/lib/social/feed-continuity";
import { getApi } from "@/lib/sdk/browser";
import { cn } from "@/lib/utils";


/* Shown only at the end of the feed, or between some posts: their code comes when one is on the page (2026-10-31, the
   Feed's first load stays under its ceiling). Server-rendered as before. */
const ContinueInReels = dynamic(() => importWithRetry(() => import("@/features/feed/continue-in-reels")).then((m) => m.ContinueInReels));
import { FriendsPromptMark } from "@/features/feed/friends-prompt-mark";
import { FRIENDS_PROMPT_AFTER_POSTS } from "@/lib/social/friends-prompt-cadence";
const SparkCard = dynamic(() => importWithRetry(() => import("@/features/feed/spark-card")).then((m) => m.SparkCard));
const PAGE = 8;
const SEEN_KEY = "frenz:feed-seen-at";
const PULL_THRESHOLD = 72;
const SWIPE_THRESHOLD = 64;
// Module-level (not component state): when the active tab's data was actually
// last fetched from the server. Survives even if SmartFeed remounts when the
// client Router Cache restores a cached /home navigation — a plain
// `useRef`/`useState` wouldn't, since those reset on every fresh mount. This
// is what lets "auto refresh while already shown" work for CROSS-PAGE
// navigation back to Home, not just the tab-backgrounded case the "Alive on
// return" effect below already covered on its own (visibilitychange never
// fires for an in-app route change — the tab itself never actually hides).
let lastFeedFetchAt = 0;
/** Inline, swipeable tabs — "Reels" isn't inline content (it opens the deck
 *  overlay), so it's handled as the swipe destination past the last one. */
const SWIPE_ORDER: HomeFeedSort[] = ["for_you", "following"];

/** A fresh reshuffle token. Same alphabet the API route sanitises to, so it
 *  always survives the round-trip intact. */
function newFeedSeed(): string {
  return Math.random().toString(36).slice(2, 10);
}

/**
 * The rendered feed list: every slot `buildSmartStream` produces, plus the
 * HilltopAds units composed in afterwards.
 *
 * A LOCAL type on purpose. Adding `hilltopad` to `SmartSlot` itself would put a
 * network-specific variant into the shared stream builder that Reels also uses,
 * and every exhaustive switch over that union would have to learn about a
 * placement it will never render.
 */
type ComposedSlot =
  | ReturnType<typeof buildSmartStream>[number]
  | { type: "hilltopad"; anchorId: string };

export function SmartFeed({
  initialItems,
  initialNextOffset,
  initialSeed,
  friendCount = 0,
  quietMode = false,
  initialAdInterval = FEED_AD_INTERVAL,
}: {
  initialItems: FeedItem[];
  initialNextOffset: number | null;
  /**
   * Insert an ad slot after every N posts; 0 for none.
   *
   * 🔴 Server-decided (2026-08-24). The core requirement of the in-feed ad
   * brief is that the ad NETWORK must not be what determines where an ad
   * appears — Frenzsave's server composes the sequence and the network only
   * fills the slot. Defaulted rather than required so every existing call site
   * keeps working unchanged; the two real ones pass the server's value.
   */
  initialAdInterval?: number;
  /** This refresh's reshuffle token, minted server-side per request (see
   *  home/page.tsx). Every page request below reuses it so the whole scroll
   *  agrees on ONE arrangement; a new one is minted only on an explicit
   *  refresh, which is what re-orders the feed. */
  initialSeed?: string;
  friendCount?: number;
  /** Feature 17 Part 13's Quiet Mode — suppresses Spark discovery cards and
   *  the "while you were away" catch-up banner; everything else (the real
   *  feed itself, infinite scroll, tab switching) is untouched. */
  quietMode?: boolean;
}) {
  const [sort, setSort] = useState<HomeFeedSort>("for_you");
  // Balanced once up front (server-rendered first page never went through
  // fetchPage's balancing below) so content-type mixing is correct from the
  // very first paint, not just after the first client-side page load.
  // Held in a ref, not state: changing it must NOT re-render on its own — it
  // only ever changes as part of a refresh that's already re-rendering.
  const seedRef = useRef<string>(initialSeed ?? newFeedSeed());
  const [items, setItems] = useState<FeedItem[]>(() => balanceByKind(initialItems));
  const [nextOffset, setNextOffset] = useState<number | null>(initialNextOffset);
  /*
    The cadence, as last stated by the server. Held in state so a later page
    can change it (an operator edit mid-scroll, say) without a remount, but
    deliberately NOT reset on tab switch — the tab caches hold posts, and
    re-reading the cadence per tab would let two tabs disagree about where ads
    go while sharing one scroll position.
  */
  const [adInterval, setAdInterval] = useState<number>(initialAdInterval);
  const [loading, setLoading] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState(false);
  const [freshCount, setFreshCount] = useState(0);
  const [away, setAway] = useState<AwaySummary | null>(null);
  const [viewer, setViewer] = useState<{ item: FeedItem; comments: boolean } | null>(null);
  const [image, setImage] = useState<FeedItem | null>(null);
  // Which slide of an album was actually tapped — an image viewer that always
  // opened on the first slide regardless of what was tapped read as broken.
  const [imageStartIndex, setImageStartIndex] = useState(0);
  // A feed "Comment" tap on an image/album should land straight in the
  // comments sheet, not just open the media.
  const [imageAutoComments, setImageAutoComments] = useState(false);
  // Lock the topbar visible while the feed is on screen: with it static, this
  // sticky tab bar sticks at ONE position — fixed once it touches the top,
  // never sliding around with scroll direction (owner spec).
  useEffect(() => lockTopbarVisible(), []);
  const [reel, setReel] = useState<{ startId?: string; commentsId: string | null; startSlideIndex?: number } | null>(null);
  /*
    🔴 Reels opened inside the feed comes back (owner, 2026-10-14: "watching feed or reels and
    navigate with the bottom nav … if a video was being watched it should continue"). This
    overlay is component state, so leaving through the bottom nav dropped it and the return
    landed on the feed instead. Leaving it OPEN is now remembered for the tab, and the return
    reopens it with no startId, which makes ReelsFeed resume its own snapshot: the same reel,
    and (resume-positions) the same second of it. Closing it with its X forgets it.
  */
  const reelSettled = useRef(false);
  useEffect(() => {
    if (reelOpenAt && Date.now() - reelOpenAt < REEL_RETURN_MS) setReel({ commentsId: null });
    else reelOpenAt = 0;
  }, []);
  useEffect(() => {
    // the first run is the mount (reel still null) and must not forget what the effect above restores
    if (!reelSettled.current) {
      reelSettled.current = true;
      return;
    }
    reelOpenAt = reel ? Date.now() : 0;
    // leaving the page with it open stamps the moment it was left, not the moment it was opened
    return () => {
      if (reel) reelOpenAt = Date.now();
    };
  }, [reel]);
  // Once an overlay has been opened we keep it mounted (it hides itself when its
  // item is null) so its close animation plays; before first use its chunk is
  // never loaded.
  const [viewerReady, setViewerReady] = useState(false);
  const [imageReady, setImageReady] = useState(false);
  // Tracks whether the ImageViewer/PostViewer chunk has actually resolved
  // (not just "we asked for it") — drives the instant fallback preview below.
  const [viewerChunksReady, setViewerChunksReady] = useState(false);
  const viewerChunksReadyRef = useRef(false);
  viewerChunksReadyRef.current = viewerChunksReady;
  const sentinel = useRef<HTMLDivElement | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  // Per-tab cache (For You / Following) so switching is instant and never
  // reloads/flashes a skeleton once a tab has been visited — each entry keeps
  // its own items/pagination cursor/dedup set, restored verbatim on return.
  const sortRef = useRef(sort);
  sortRef.current = sort;
  const cacheRef = useRef<Partial<Record<HomeFeedSort, { items: FeedItem[]; nextOffset: number | null; seen: Set<string> }>> | null>(null);
  if (!cacheRef.current) {
    cacheRef.current = {
      /*
        🔴 The SSR page is de-duplicated too, not just later pages.

        Page 0 is assembled server-side from organic posts PLUS injected
        reposts, so it can already contain the same video twice before any
        merging happens — and this is a downloader, where "the same video" means
        two different post ids far more often than it does anywhere else. See
        lib/social/feed-dedupe.ts.
      */
      for_you: (() => {
        const deduped = dedupeFeedItems(initialItems);
        return { items: balanceByKind(deduped), nextOffset: initialNextOffset, seen: seenFromItems(deduped) };
      })(),
    };
  }
  // Scroll position per tab, so switching back "continues from where it
  // stopped" instead of resetting to the top. `direction` drives which way
  // the slide/fade transition below plays (1 = forward/left, -1 = back/right).
  const scrollPosRef = useRef<Partial<Record<HomeFeedSort, number>>>({});
  const restoreScrollFor = useRef<HomeFeedSort | null>(null);
  // the post at the top of the screen per tab, and how far into it (2026-10-15) — what a return lands on
  const anchorPosRef = useRef<Partial<Record<HomeFeedSort, ScrollAnchor | null>>>({});
  // a return restores many posts at once: they appear in place, without each one's fade-in
  const [instant, setInstant] = useState(false);
  const restoreStop = useRef<(() => void) | null>(null);
  const [direction, setDirection] = useState(0);

  // Snapshot the active tab + scroll position to localStorage, so leaving
  // `/home` and coming back — even after a real app restart — restores
  // "instantly resumed" rather than the plain SSR first page. Reads live refs
  // only (never a stale closure), safe to call from anywhere without adding
  // it to effect dependency arrays.
  const persistContinuity = useCallback((opts?: { sort?: HomeFeedSort; scrollY?: number }) => {
    if (typeof window === "undefined" || !cacheRef.current) return;
    const sort = opts?.sort ?? sortRef.current;
    saveFeedContinuity({
      sort,
      scrollY: opts?.scrollY ?? window.scrollY,
      anchor: anchorPosRef.current[sort] ?? null,
      tabs: cacheRef.current,
    });
  }, []);

  // Restore the last-visited tab, its loaded pages, and scroll position —
  // once, right after mount. Deliberately an effect (not a useState lazy
  // initializer): the very first render must match the server's SSR output
  // exactly (props-seeded `for_you` page 0) to avoid a hydration mismatch,
  // the same constraint `lib/social/story-seen.ts`'s unseen/seen rings
  // already follow. Runs before the "warm the Following tab" idle-prefetch
  // effect below (source order), so a restored Following cache is never
  // redundantly re-fetched.
  useEffect(() => {
    const snap = loadFeedContinuity();
    if (!snap) return;
    const restoredTabs: NonNullable<typeof cacheRef.current> = {};
    for (const [k, v] of Object.entries(snap.tabs) as [HomeFeedSort, { items: FeedItem[]; nextOffset: number | null }][]) {
      // A restored snapshot was written by an older build that only tracked
      // ids, so it is re-keyed on the media identity here rather than trusted.
      restoredTabs[k] = { items: v.items, nextOffset: v.nextOffset, seen: seenFromItems(v.items) };
    }
    // Merge (not replace): keep the props-seeded fallback for any tab the
    // snapshot didn't happen to include.
    cacheRef.current = { ...cacheRef.current, ...restoredTabs };
    const activeTab = restoredTabs[snap.sort];
    if (!activeTab) return;
    setSort(snap.sort);
    setItems(activeTab.items);
    setNextOffset(activeTab.nextOffset);
    // Piggyback on the existing tab-switch scroll-restore effect below —
    // it's already keyed on `[sort, items]` and watches this exact ref pair.
    scrollPosRef.current[snap.sort] = snap.scrollY;
    anchorPosRef.current[snap.sort] = snap.anchor ?? null;
    restoreScrollFor.current = snap.sort;
    setInstant(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Throttled scroll-position capture (min 1.5s between writes — cheap, but
  // no reason to hit localStorage on every scroll tick). Tab switches and
  // every real feed fetch also persist immediately (see `changeSegment` /
  // `fetchPage`), so this listener mainly covers "left mid-scroll, same tab."
  //
  // 🔴 The unmount save used `window.scrollY` (owner, 2026-10-14: "navigate to a
  // different page with the bottom nav, it starts the page from the top"). By the
  // time a passive effect's cleanup runs on a route change, Next has ALREADY
  // scrolled the new page to the top in its layout phase, so it saved 0 and the
  // feed came back at the top. The position is now tracked on every scroll (a ref
  // write, no storage) and the unmount saves that last real position.
  const lastScrollY = useRef(0);
  useEffect(() => {
    let lastAt = 0;
    let anchorTimer = 0;
    lastScrollY.current = window.scrollY;
    let warmed = false;
    const onScroll = () => {
      lastScrollY.current = window.scrollY;
      // someone who scrolls may leave and come back: have the landing code ready by then
      if (!warmed) {
        warmed = true;
        void loadAnchorRestore();
      }
      // which post the reader is on — read once the scroll pauses, never per scroll tick
      window.clearTimeout(anchorTimer);
      anchorTimer = window.setTimeout(() => {
        anchorPosRef.current[sortRef.current] = readReaderAnchor(FEED_POST_ATTR, ANCHOR_PROBE_Y, tabScope(sortRef.current));
      }, 120);
      const now = Date.now();
      if (now - lastAt < 1500) return;
      lastAt = now;
      persistContinuity();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(anchorTimer);
      persistContinuity({ scrollY: lastScrollY.current }); // final save on unmount (e.g. navigating away)
    };
  }, [persistContinuity]);

  // Quiet Mode: no Spark/discovery cards interleaved into the stream at all.
  const deck = useMemo(() => (quietMode ? [] : buildSparkDeck({ friendCount })), [friendCount, quietMode]);
  // Every loaded video, in feed order — the reel playlist. Kept live so the open
  // deck keeps growing as the feed loads more (infinite, TikTok-style).
  const videos = useMemo(() => items.filter((i) => i.mediaKind === "video"), [items]);
  /*
    id → the NEXT video's URL in reel order, so a card that starts playing can
    warm the clip the first swipe in Reels will land on (owner: "every video
    watching on feed should automatically download and clear the path for reels
    so when is clicked it doesnt load a bit").

    Built from `videos`, which IS the reel playlist — the deck `openViewer`
    seeds is this same array, so "next in the feed" and "next in Reels" are the
    same clip by construction rather than by coincidence.

    Values are plain strings, so a card's prop is referentially stable as the
    feed grows: appending a page only changes the entry for what used to be the
    LAST video (undefined → a URL), leaving every other memoized card untouched.
  */
  const nextVideoSrcById = useMemo(() => {
    const m = new Map<string, string>();
    for (let i = 0; i < videos.length - 1; i++) {
      const next = videos[i + 1]?.mediaUrl;
      if (next) m.set(videos[i]!.id, next);
    }
    return m;
  }, [videos]);
  // Latest videos via a ref so openViewer stays a STABLE callback — memoized feed
  // cards then never re-render just because the list grew.
  const videosRef = useRef(videos);
  videosRef.current = videos;
  // Warm every full-screen viewer's chunk once the feed itself has settled —
  // whichever a viewer taps next (a video, an image, or Reels), its code is
  // already sitting in the browser's module cache, so opening never shows a
  // loading frame. Also prefetches the /reels ROUTE itself (not just its JS):
  // `onSegment` below falls back to a real navigation there when no video is
  // loaded yet, and that fallback should be just as instant as the in-place
  // deck. Deferred to idle time so none of this competes with the feed's own
  // first paint/hydration.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const ric = window.requestIdleCallback ?? ((cb: IdleRequestCallback) => window.setTimeout(() => cb({} as IdleDeadline), 1500));
    const cic = window.cancelIdleCallback ?? window.clearTimeout;
    const id = ric(() => {
      preloadReelsFeed();
      void preloadPostViewers().then(() => setViewerChunksReady(true));
      router.prefetch("/reels");
    });
    /*
      🔴 NOTHING HEAVY WHILE THE FEED PLAYS (owner 2026-10-31, after 77d8f92: "the feed videos and cards now take time to
      load and play while scrolling … revert it back how it was"). 77d8f92 prefetched the WHOLE /reels page (a server
      render of 24 reels) once the Feed loaded and again on the first video play — on mobile data that ran right
      against the Feed's own videos. Back to the light prefetch above; the full one happens only on a press of the tab.
    */
    return () => cic(id);
  }, [router]);

  // Videos open the full-screen reel INSTANTLY (client-side, no navigation/server
  // round-trip) seeded on the tapped clip; everything else opens the split viewer.
  // `startIndex` is which SLIDE of an album was actually tapped in the feed's
  // inline carousel — without it every album always opened on its first item.
  const openViewer = useCallback((it: FeedItem, comments = false, startIndex = 0) => {
    const isAlbum = (it.mediaItems?.length ?? 0) > 1;
    // The reel viewer's internal album logic only tracks VIDEO slides (it
    // filters mediaItems down to videos) — correct for an all-video album,
    // but index math would be wrong for a MIXED photo+video album (its cover
    // can still be a video). Mixed albums always go through the image
    // viewer's swipe stage instead, which renders every slide in order
    // regardless of kind.
    const allVideo = isAlbum && it.mediaItems!.every((m) => m.kind === "video");
    if (it.mediaKind === "video" && (!isAlbum || allVideo)) {
      if (!startIndex) handOffFeedVideo(it.id);
      setReel({ startId: it.id, commentsId: comments ? it.id : null, startSlideIndex: startIndex });
    } else if (isAlbum || it.mediaKind === "image") {
      // Photos (and photo/mixed albums) open full-screen + immersive
      // (closeable like X / Instagram). `comments` was previously dropped
      // here — a feed "Comment" tap on an image/album silently opened the
      // media without ever showing the comments sheet.
      setImageReady(true);
      setImage(it);
      setImageStartIndex(startIndex);
      setImageAutoComments(comments);
      // Belt-and-suspenders: kick the fetch again right at the moment of
      // open, in case this tap landed before the idle-preload above (or the
      // tap-time prefetch in FeedImage/MediaCarousel) had a chance to run —
      // a no-op if already in flight/resolved (dynamic imports are cached).
      if (!viewerChunksReadyRef.current) {
        void import("@/features/feed/image-viewer").then(() => setViewerChunksReady(true));
      }
    } else {
      setViewerReady(true);
      setViewer({ item: it, comments });
    }
  }, []);

  const fetchPage = useCallback(
    /**
     * `silent` — fetch and swap content in WITHOUT painting any loading state.
     *
     * Owner (2026-07-16): "recheck homepage so it never reloads on every
     * entry." The cross-page navigation back to Home was already instant (the
     * 6h `staleTimes.dynamic` serves it from the client Router Cache) — but
     * "alive on return" then immediately called this with `replace: true`,
     * which flipped `switching` and repainted the whole feed as loading ON TOP
     * of the already-restored content. So Home looked like it reloaded on every
     * entry, even though the navigation itself never did.
     *
     * Silent keeps the freshness and drops the flash: the restored content stays
     * on screen and is replaced only once the new data has actually arrived.
     * Deliberately NOT applied to a user-initiated refresh (pull-to-refresh /
     * the new-posts pill) — there the spinner is the acknowledgement that the
     * tap did something, and removing it would feel broken.
     */
    async (s: HomeFeedSort, offset: number, replace: boolean, silent = false, pinNew = false) => {
      const isActiveTab = () => s === sortRef.current;
      // Only the tab actually on screen shows loading UI — a background
      // prefetch of the other tab (below) must stay invisible.
      if (isActiveTab() && !silent) {
        if (replace) setSwitching(true);
        else setLoading(true);
        setError(false);
      }
      try {
        // Through the shared SDK — same client/path (auth, dedupe, retry, timeout)
        // the native apps use.
        const data = await getApi().action<{ items: FeedItem[]; nextOffset: number | null; adInterval?: number }>(
          "/api/home-feed",
          {
            method: "GET",
            /*
              🔴 `offset` IS A POST OFFSET AND ADS NEVER TOUCH IT (2026-08-24).
              Callers pass `nextOffset` (the server's own post cursor) or
              `items.length` — and `items` holds posts only, because ad slots
              are composed at RENDER time in `buildSmartStream` and never enter
              this array. If an ad ever counted here the cursor would run ahead
              of the dataset and the feed would silently skip real posts.
            */
            /*
              `pinNew` is sent ONLY by the new-posts pill (see `refreshTop`).
              Since 2026-08-26 the server reshuffles the WHOLE catalogue by
              default instead of pinning the newest post on every request — the
              owner's "it shouldnt show a fixed new post". The pill is the one
              action that names specific posts to the viewer, so it is the one
              request that pins them; omitted everywhere else, including here on
              pagination, where pinning would re-pin page 1's post onto page 2.
            */
            query: { sort: s, offset, limit: PAGE, seed: seedRef.current, ...(pinNew ? { pinNew: "1" } : {}) },
          },
        );
        // The server restates the cadence on every page, so it can change
        // mid-scroll without a reload. Optional for back-compat with a cached
        // response predating the field — falling back to the current value
        // rather than to 0, which would make ads vanish on one stale page.
        if (typeof data.adInterval === "number") setAdInterval(data.adInterval);
        const entry = cacheRef.current![s] ?? { items: [], nextOffset: null, seen: new Set<string>() };
        if (replace) {
          const deduped = dedupeFeedItems(data.items);
          entry.seen = seenFromItems(deduped);
          entry.items = balanceByKind(deduped);
        } else {
          // Filters on post id AND on media identity, so a repost of something
          // already in the stream — or somebody else's upload of the same clip —
          // no longer arrives as a second entry (owner, 2026-08-11).
          const fresh = acceptFeedItems(data.items, entry.seen);
          // Balance only the new page, seeded with the last couple of already-
          // rendered items so the run-cap carries across the page boundary —
          // balancing the WHOLE accumulated list on every page load would
          // visibly reshuffle posts a viewer has already seen (see
          // buildSmartStream's `balance: false` below, which relies on pages
          // arriving pre-balanced instead of re-balancing the full stream).
          const context = entry.items.slice(-2);
          const balancedFresh = balanceByKind([...context, ...fresh]).slice(context.length);
          entry.items = [...entry.items, ...balancedFresh];
        }
        entry.nextOffset = data.nextOffset;
        cacheRef.current![s] = entry;
        if (isActiveTab()) {
          setItems(entry.items);
          setNextOffset(entry.nextOffset);
          if (replace) lastFeedFetchAt = Date.now();
        }
        persistContinuity();
      } catch {
        // A silent refresh must fail silently too: the viewer already has
        // perfectly good content on screen, and throwing them a full-width
        // error state because a BACKGROUND refetch blipped would be strictly
        // worse than showing them slightly older posts. The next return retries.
        if (isActiveTab() && !silent) setError(true);
      } finally {
        if (isActiveTab() && !silent) {
          setLoading(false);
          setSwitching(false);
        }
      }
    },
    [persistContinuity],
  );

  // Silently warm the Following tab's data once the feed has settled, so the
  // FIRST tap on "Following" is also instant instead of showing a skeleton
  // (fetchPage no-ops on the visible UI here since Following isn't active yet).
  useEffect(() => {
    if (typeof window === "undefined" || cacheRef.current?.following) return;
    const ric = window.requestIdleCallback ?? ((cb: IdleRequestCallback) => window.setTimeout(() => cb({} as IdleDeadline), 1500));
    const cic = window.cancelIdleCallback ?? window.clearTimeout;
    const id = ric(() => void fetchPage("following", 0, true));
    return () => cic(id);
  }, [fetchPage]);

  /*
    Step 13: the Exclusive page's tab row links back here with ?tab=for_you|following. Read once, after
    the continuity restore, then stripped from the address so a reload or a back-swipe isn't re-steered.
  */
  useEffect(() => {
    /*
      2026-10-31: the Exclusive page's row now goes to plain /home (the bottom nav's cached page — no reload) and hands
      the tab over in memory; ?tab= is still honoured for an old link. Taken once, so a later visit isn't re-steered.
    */
    const requested = takeRequestedFeedTab();
    const fromUrl = new URLSearchParams(window.location.search).get("tab");
    if (fromUrl === "for_you" || fromUrl === "following") {
      const url = new URL(window.location.href);
      url.searchParams.delete("tab");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
    const want = requested ?? (fromUrl === "for_you" || fromUrl === "following" ? fromUrl : null);
    if (want !== "for_you" && want !== "following") return;
    const id = window.setTimeout(() => changeSegmentRef.current?.(want), 0);
    return () => window.clearTimeout(id);
  }, []);
  const changeSegmentRef = useRef<((s: HomeFeedSort) => void) | null>(null);

  const changeSegment = (s: HomeFeedSort) => {
    if (s === sort) return;
    // Remember exactly where we're leaving so returning here resumes at the
    // same scroll position instead of jumping to the top.
    scrollPosRef.current[sort] = window.scrollY;
    anchorPosRef.current[sort] = readReaderAnchor(FEED_POST_ATTR, ANCHOR_PROBE_Y, tabScope(sort));
    restoreScrollFor.current = s;
    setDirection(SWIPE_ORDER.indexOf(s) > SWIPE_ORDER.indexOf(sort) ? 1 : -1);
    setSort(s);
    // Instant, no reload/skeleton flash, no jump — a visited tab's items are
    // shown verbatim from cache; only a never-visited tab fetches (rare, since
    // the idle prefetch above warms it ahead of time).
    const cached = cacheRef.current![s];
    if (cached) {
      /*
        A visited tab comes back IN PLACE (owner, 2026-10-31: "going back to for you from following reloads the whole
        feed page"): no per-card fade-in, the same as a return to the Feed (the continuity restore above). The
        restore effect turns it off again after RESTORE_HOLD_MS, so new pages loading in still fade.
      */
      setInstant(true);
      setItems(cached.items);
      setNextOffset(cached.nextOffset);
      setError(false);
      // fetchPage persists on its own completion; a cache-hit switch doesn't
      // go through it, so persist here with the scroll position the new tab
      // is ABOUT to be restored to (`window.scrollY` hasn't updated yet).
      persistContinuity({ sort: s, scrollY: scrollPosRef.current[s] ?? 0 });
    } else {
      void fetchPage(s, 0, true);
    }
  };
  changeSegmentRef.current = changeSegment;

  // Opens the full reels experience IN PLACE — instant, no route change or
  // loader — seeded on the first already-loaded video (its JS chunk + the
  // /reels route are both idle-preloaded on mount, see the effect above, so
  // this really is instant). Only if nothing is loaded yet do we fall back to
  // navigating to the /reels route. Shared by the "Reels" segmented tab AND
  // the "Continue in Reels" card at the bottom of an exhausted feed.
  const openReelsInPlace = useCallback(() => {
    const first = videosRef.current[0];
    if (first) setReel({ startId: first.id, commentsId: null });
    else router.push("/reels");
  }, [router]);

  // The third tab is "Reels" on every device — see openReelsInPlace above.
  const onSegment = (key: HomeFeedSort) => {
    if (key === "recent") {
      openReelsInPlace();
      return;
    }
    changeSegment(key);
  };

  // Lifts the For You/Following/Reels control into the shared top nav (owner
  // spec) — only re-set when `sort` itself changes (not on every feed
  // re-render), since that's the only thing the rendered tabs actually
  // reflect; `onSegment`/`preloadReelsFeed` are re-captured fresh each run,
  // which is fine — `changeSegment` reads the current `sort` via this same
  // closure, so it's never stale between sort changes. Cleared on unmount so
  // every other page's topbar search bar is untouched.
  //
  // 🔴 ALSO cleared while the in-place Reels overlay is open (owner,
  // 2026-08-18: "this NAV is glitching, when I click on feed while in the
  // reels page it doesn't move, but when I click on following it just
  // brings me to feed"). `openReelsInPlace` sets `reel` without touching
  // `sort`, so this effect never re-ran and `FeedTopbarTabs` (For You /
  // Following / Reels) stayed mounted and tappable in the topbar, sitting
  // directly under ReelsFeed's OWN `ReelTabs` (For You / Following / Feed) —
  // two different controls, two different meanings for "Following", fighting
  // over the same taps. Only one can own this screen region at a time.
  /*
    The tab row (design/Feed.dc.html, 2026-10-18) is the Feed's own row under the top bar, ABOVE the
    stories — so on /home it portals into the slot the page puts there (FEED_TABS_SLOT_ID), and renders
    inline at the top of the feed anywhere that slot does not exist. It used to live in the top bar's
    centre slot. Still hidden while the in-place Reels overlay is open: only one control owns the
    screen at a time (owner, 2026-08-18).
  */
  const [tabsSlot, setTabsSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setTabsSlot(document.getElementById(FEED_TABS_SLOT_ID));
  }, [pathname]);
  const tabs = reel ? null : <FeedTopbarTabs sort={sort} onSegment={onSegment} showReelsLink={pathname === "/feed" || pathname === "/home"} />;

  // Restores the scroll position saved for a tab, once its content has
  // actually rendered (so the page is tall enough to scroll to it). Guarded so
  // it only fires once per real switch, not on every subsequent items change
  // (e.g. infinite-scroll loading more of the CURRENT tab).
  useEffect(() => {
    if (restoreScrollFor.current !== sort) return;
    restoreScrollFor.current = null;
    const y = scrollPosRef.current[sort] ?? 0;
    /*
      🔴 Back to the same POST, not the same pixel (owner, 2026-10-15: "it starts to lag and
      come down to where I was slowly and lagging badly and also doesn't get it accurately").
      This used to re-run scrollTo(y) on every frame for a second while the restored cards
      laid out: the page grew under it, so it crawled down, and once the media above had sized
      itself y pointed at another post. Now it lands on the saved post once, corrects only
      when the page really changes size, and the reader's first touch ends it
      (lib/dom/scroll-anchor.ts). Not cancelled by a later `items` change (a page loading in).
    */
    const anchor = anchorPosRef.current[sort] ?? null;
    void loadAnchorRestore().then(({ restoreToAnchor }) => {
      restoreStop.current?.();
      restoreStop.current = restoreToAnchor({
        anchor: anchor && { ...anchor },
        fallbackY: y,
        attr: FEED_POST_ATTR,
        scope: () => tabScope(sort),
        holdMs: RESTORE_HOLD_MS,
        onLanded: (at) => {
          lastScrollY.current = at;
        },
      });
    });
    window.setTimeout(() => setInstant(false), RESTORE_HOLD_MS);
  }, [sort, items]);
  // a landing still holding the reader's post stops when the feed leaves the page
  useEffect(() => () => restoreStop.current?.(), []);

  // A decisive horizontal swipe on the feed switches tabs instantly, the same
  // as tapping — swiping past "Following" opens Reels (same action as tapping
  // its tab). Disambiguated from vertical scroll/pull-to-refresh via the same
  // axis-lock the reel viewer uses.
  const swipeTo = useCallback(
    (dir: "left" | "right") => {
      const idx = SWIPE_ORDER.indexOf(sort);
      if (dir === "left") {
        if (idx < SWIPE_ORDER.length - 1) changeSegment(SWIPE_ORDER[idx + 1]!);
        else onSegment("recent");
      } else if (idx > 0) {
        changeSegment(SWIPE_ORDER[idx - 1]!);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sort],
  );

  const remove = useCallback((id: string) => setItems((prev) => prev.filter((i) => i.id !== id)), []);

  const refreshTop = useCallback(() => {
    // A new token here is what actually re-orders the feed (owner: "every
    // refresh should reshuffle the feed post arrangement like tiktok"). Only on
    // an EXPLICIT refresh — pull-to-refresh, or tapping the new-posts pill.
    // Deliberately NOT on the background auto-refresh (app-visible / reconnect
    // / re-nav, below): those fire while the viewer is mid-read, and reshuffling
    // under them would move the post they're looking at.
    seedRef.current = newFeedSeed();
    setFreshCount(0);
    // `pinNew` — the pill just told the viewer "N new posts", so those posts
    // must actually be at the top when it reloads. This is the ONLY caller that
    // passes it; a plain entry or pull-to-refresh reshuffles across the whole
    // catalogue instead of re-anchoring on the same newest post every time.
    void fetchPage(sort, 0, true, false, true);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, [fetchPage, sort]);

  /* ── While you were away ─────────────────────────────────────────────── */
  useEffect(() => {
    try {
      const prev = Number(localStorage.getItem(SEEN_KEY)) || null;
      setAway(summarizeAway(initialItems, prev));
      localStorage.setItem(SEEN_KEY, String(Date.now()));
    } catch {
      /* storage blocked */
    }
    // Only on first mount — compares against the *previous* visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── Your new post, on top ───────────────────────────────────────────
     Owner, 2026-10-14: "When a user create a post it should appear instantly
     on the feed after post have successfully uploaded, he don't need to be
     looking for the post." The composer marks the post (just-published.ts);
     here For You reloads page 0 with `pinNew` and the post hoisted to the top,
     at scroll 0. Runs AFTER the continuity restore above (source order) so it
     wins over the saved tab and scroll, and BEFORE "alive on return" below,
     whose silent un-pinned refetch it pre-empts by stamping `lastFeedFetchAt`. */
  useEffect(() => {
    const postId = takeJustPublished();
    if (!postId) return;
    lastFeedFetchAt = Date.now();
    seedRef.current = newFeedSeed();
    setFreshCount(0);
    sortRef.current = "for_you";
    setSort("for_you");
    restoreScrollFor.current = null;
    scrollPosRef.current.for_you = 0;
    window.scrollTo({ top: 0 });
    void fetchPage("for_you", 0, true, false, true).then(() => {
      const entry = cacheRef.current?.for_you;
      if (!entry) return;
      entry.items = hoistById(entry.items, postId);
      if (sortRef.current === "for_you") setItems(entry.items);
      persistContinuity();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount, like the restore above
  }, []);

  /* ── "New posts" pill ─────────────────────────────────────────────────
     Part 9 (2026-10-09): this was a Realtime subscription to EVERY insert on
     the whole `posts` table, with no filter. Postgres checked RLS for every
     open feed on every post made anywhere, and each feed kept a socket busy,
     just to bump a counter. It is now the same quiet page-0 diff the return
     path already uses (below), run every 5 minutes while the feed is VISIBLE.
     That is one cheap request per viewer per 5 minutes, and nothing while
     hidden. */
  /* ── Alive on return: auto-refresh on app-visible / reconnect / re-nav ─── */
  // Realtime lights the "new posts" pill while the tab is CONNECTED — this
  // covers the gap it can't see: posts made while the app was backgrounded
  // (installed-PWA switch-away) or the device was offline. Returning after
  // ≥2 min: at the top of the feed we refresh in place (feels instantly
  // alive); mid-scroll we never yank content — we quietly diff page 0 and
  // light the same pill instead.
  const lastHiddenAt = useRef<number | null>(null);
  useEffect(() => {
    const STALE_MS = 2 * 60_000;

    const checkQuietly = async () => {
      try {
        const data = await getApi().action<{ items: FeedItem[] }>("/api/home-feed", {
          method: "GET",
          query: { sort: sortRef.current, offset: 0, limit: PAGE },
        });
        const seen = cacheRef.current?.[sortRef.current]?.seen;
        // Counted on the same identity the merge will use, or the "N new posts"
        // pill promises items that then get de-duplicated away on tap — a pill
        // that refreshes into nothing is worse than no pill.
        const fresh = data.items.filter((i) => !seen?.has(i.id) && !seen?.has(mediaIdentity(i))).length;
        if (fresh > 0) setFreshCount((n) => Math.max(n, fresh));
      } catch {
        /* offline blip — the next return will retry */
      }
    };

    const revive = (idleFor: number) => {
      if (idleFor < STALE_MS) return;
      if (window.scrollY <= 8) {
        setFreshCount(0);
        // SILENT (owner: "homepage should never reload on every entry"). This
        // is not user-initiated — the viewer just navigated back to Home and
        // their content is already on screen from the Router Cache. Painting a
        // loading state over it was the entire "Home reloads every time"
        // symptom. Note this keeps the CURRENT seed, so nothing reshuffles
        // under them either: only genuinely new posts appear, and (since
        // rankForYou pins anything under 30min) they land at the top where
        // they're visible rather than silently mixed into the middle.
        void fetchPage(sortRef.current, 0, true, true);
      } else {
        void checkQuietly();
      }
    };

    // Covers returning to Home via cached CROSS-PAGE navigation (the very
    // long staleTimes.dynamic in next.config.ts is what makes that navigation
    // itself instant — this is the "stay fresh anyway" half of that trade).
    // visibilitychange below can't see this case: the tab was never actually
    // hidden, only the in-app route changed and came back. `lastFeedFetchAt`
    // is module-level, so it correctly reflects elapsed time regardless of
    // whether this exact component instance persisted the whole time or got a
    // fresh mount when the cached route was restored.
    if (lastFeedFetchAt === 0) lastFeedFetchAt = Date.now(); // true first mount — SSR data is already fresh
    else revive(Date.now() - lastFeedFetchAt);

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        lastHiddenAt.current = Date.now();
      } else if (lastHiddenAt.current !== null) {
        revive(Date.now() - lastHiddenAt.current);
        lastHiddenAt.current = null;
      }
    };
    const onOnline = () => revive(Number.MAX_SAFE_INTEGER);
    // the "new posts" pill while the feed stays open and visible (replaces the table-wide Realtime feed)
    const pill = window.setInterval(() => {
      if (document.visibilityState === "visible") void checkQuietly();
    }, 5 * 60_000);

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    return () => {
      window.clearInterval(pill);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
    };
  }, [fetchPage]);

  /* ── Infinite scroll ─────────────────────────────────────────────────── */
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && nextOffset !== null && !loading && !switching) {
          void fetchPage(sort, nextOffset, false);
        }
      },
      // 2400px ≈ three phone screens of runway. 800px was barely ONE, and a feed
      // card is close to a full screen tall — so the next page only began
      // fetching about one post before it was needed, and a fast scroll outran
      // it (owner, 2026-07-17: "the scrolling loads slowly and shows white
      // first instead of prefetching the next 5 to 10 post").
      //
      // NOTE this only buys the page DATA earlier. It is NOT the whole fix: the
      // white block in the owner's screenshot is a card that HAS its data and is
      // waiting on its IMAGE, which next/image lazy-loads (see FeedImage). The
      // media warm-window is the other half and is still to do.
      { rootMargin: "2400px 0px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [nextOffset, loading, switching, sort, fetchPage]);

  /* ── Premium pull-to-refresh (touch) ─────────────────────────────────── */
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const pullStart = useRef<number | null>(null);

  // Horizontal swipe-to-switch-tabs shares the same touch handlers as
  // pull-to-refresh — axis-locked (as reels does) so a mostly-vertical drag
  // never gets misread as a swipe, and vice versa.
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const swipeAxis = useRef<"h" | "v" | null>(null);

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    const y = t?.clientY;
    if (y !== undefined && window.scrollY <= 0 && !refreshing) pullStart.current = y;
    else pullStart.current = null;
    // Gestures that begin inside a horizontal scroller (album carousel, photo
    // rails) belong to that scroller — never read them as a tab swipe.
    const insideHScroll = !!(e.target as Element | null)?.closest?.("[data-hscroll]");
    swipeStart.current = t && !insideHScroll ? { x: t.clientX, y: t.clientY } : null;
    swipeAxis.current = null;
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const t = e.touches[0];
    const y = t?.clientY;
    if (pullStart.current !== null && y !== undefined) {
      const delta = y - pullStart.current;
      if (delta > 0 && window.scrollY <= 0) setPull(Math.min(110, delta * 0.5));
      else if (pull !== 0) setPull(0);
    }
    if (swipeStart.current && swipeAxis.current === null && t) {
      const dx = Math.abs(t.clientX - swipeStart.current.x);
      const dy = Math.abs(t.clientY - swipeStart.current.y);
      if (dx > 10 || dy > 10) swipeAxis.current = dx > dy ? "h" : "v";
    }
  };
  const onTouchEnd = async (e: React.TouchEvent) => {
    if (swipeAxis.current === "h" && swipeStart.current) {
      const endX = e.changedTouches[0]?.clientX ?? swipeStart.current.x;
      const dx = endX - swipeStart.current.x;
      if (Math.abs(dx) > SWIPE_THRESHOLD) swipeTo(dx < 0 ? "left" : "right");
    }
    swipeStart.current = null;
    swipeAxis.current = null;

    if (pullStart.current === null) return;
    pullStart.current = null;
    if (pull >= PULL_THRESHOLD) {
      setRefreshing(true);
      setPull(PULL_THRESHOLD);
      haptic("selection");
      // A NEW reshuffle token — this is what actually re-orders the feed (owner:
      // "drag down in feed doesnt reshuffle posts"). Pull-to-refresh was calling
      // fetchPage with the SAME `seedRef`, so the server returned the identical
      // arrangement; minting a fresh seed first is exactly what the new-posts
      // pill's `refreshTop` already does, and what makes a pull "feel like a
      // refresh" instead of a silent re-fetch of the same order.
      seedRef.current = newFeedSeed();
      setFreshCount(0);
      await fetchPage(sort, 0, true);
      setRefreshing(false);
    }
    setPull(0);
  };

  /*
    🔴 A pull the system took away (owner, 2026-10-29: after leaving the app and coming back, "much gap between the top
    nav and the feed card"). Swiping up to the home screen, a call or a notification CANCELS the touch: no touchend ever
    comes, so the pull spacer (up to 110 px) stayed open above the content. A cancelled touch, or the page going to the
    background, drops the pull.
  */
  const cancelPull = () => {
    pullStart.current = null;
    swipeStart.current = null;
    swipeAxis.current = null;
    if (!refreshing) setPull(0);
  };
  useEffect(() => {
    // a refresh in flight holds its spinner at the threshold — that one ends on its own
    const drop = () => {
      pullStart.current = null;
      setPull((p) => (p === PULL_THRESHOLD ? p : 0));
    };
    const onVisibility = () => document.visibilityState === "hidden" && drop();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", drop);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", drop);
    };
  }, []);

  const pullProgress = Math.min(1, pull / PULL_THRESHOLD);

  /* ── Build the smart stream from the loaded items ─────────────────────── */
  /*
    Ad slots are composed HERE, alongside spark cards, by the same pure
    function (2026-08-24). Two consequences worth stating:

    1. This `useMemo` runs during SERVER RENDER too — `SmartFeed` is a client
       component, but Next still renders it to HTML — so the first ad slot is
       part of the initial markup rather than something that appears after
       hydration. That is what makes the sequence server-decided in practice as
       well as in principle.

    2. `adInterval` comes from the SERVER payload, not from reading the
       constant here. The ad network is never consulted about WHERE a slot
       goes, and a future change (an operator setting, a per-plan or
       per-experiment cadence) needs no client change at all.

    Deps are unchanged apart from `adInterval`, so this recomputes exactly as
    often as it did before — appending a page, not on every render.
  */
  /*
    🔴 NO DISCOVERY CARDS BETWEEN POSTS (owner, 2026-11-01: "replace this discovery card section in the feed" with the Add
    friends section, full screen). The Spark deck stays only where the feed is empty (ZeroEmptyFeed); in the stream its
    place is taken by FriendsPromptMark after the FRIENDS_PROMPT_AFTER_POSTS-th post (below).
  */
  const stream = useMemo(
    () => buildSmartStream(items, { balance: false, adEvery: adInterval }),
    [items, adInterval],
  );

  /*
    🔴 HILLTOPADS IN THE FEED, ON ITS OWN CADENCE (owner's brief §3B: "1
    HilltopAds feed ad every 8-12 organic feed items … Make this configurable").

    Nothing above this line changes. `buildSmartStream` and `insertAdSlots` keep
    their interval, their keys and their tests: they drive the `feed_inline`
    zone that AdSense and Adsterra already serve, and re-keying a working
    placement to make room for a new network would reinitialise every visible ad
    in the feed — the first rule of the brief, and §10 of the older one.

    So Hilltop counts organic posts itself and is COMPOSED IN afterwards.

    🔴 Composed into the array rather than wrapped around a card in the map.
    `AnimatePresence` tracks its DIRECT children to run exit animations, so
    returning a Fragment holding a card plus an ad would hide the card from it
    and silently break the feed's transitions. Every entry stays a direct child
    with its own stable key.
  */
  const hilltopAnchors = useHilltopFeedSlots(
    useMemo(() => stream.flatMap((x) => (x.type === "post" ? [x.item.id] : [])), [stream]),
  );
  // the post the full-screen Add friends waits behind — once the reader has scrolled past it (FriendsPromptMark)
  const friendsPromptAfter = useMemo(() => stream.filter((x) => x.type === "post")[FRIENDS_PROMPT_AFTER_POSTS - 1]?.item.id ?? null, [stream]);
  const composed = useMemo<ComposedSlot[]>(
    () =>
      stream.flatMap((slot): ComposedSlot[] =>
        slot.type === "post" && hilltopAnchors.has(slot.item.id)
          ? [slot, { type: "hilltopad", anchorId: slot.item.id }]
          : [slot],
      ),
    [stream, hilltopAnchors],
  );

  return (
    <section
      className="relative"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={cancelPull}
      // Vertical scroll/pull-to-refresh stays entirely native; horizontal
      // swipes are read in JS only (never blocked), same as the reel viewer.
      style={{ touchAction: "pan-y" }}
    >
      {/*
        🔴 COMFORTABLE READING WIDTH ON DESKTOP (owner, 2026-08-17 redesign
        spec, section 24): "Do not stretch the feed across the entire screen.
        Use a centered feed column with an appropriate maximum width."
        `AppContent` (features/app-shell/app-content.tsx) caps the whole
        main+rightRail ROW at 1600px, shared by every app page — scoping the
        actual reading-column cap HERE instead keeps that shared component
        untouched. Only matters ≥ this breakpoint: 42rem (672px) is wider than
        any phone viewport, so mobile is unaffected; between `lg` and `xl` the
        right rail is hidden (home/page.tsx), so without this the feed's
        `flex-1` column would otherwise stretch to fill nearly the full
        1600px row on a laptop-width screen.
      */}
      <div className="mx-auto w-full max-w-2xl">
      {tabs ? (tabsSlot ? createPortal(tabs, tabsSlot) : <div className="-mx-3 mb-3 sm:-mx-4">{tabs}</div>) : null}
      {/* Premium pull-to-refresh indicator */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 z-30 flex justify-center overflow-hidden"
        style={{ height: pull, opacity: pull > 4 ? 1 : 0 }}
      >
        <div className="relative flex items-center justify-center" style={{ transform: `translateY(${pull - 40}px)` }}>
          {/* Colorless, quiet refresh hint — a faint grayscale F (no colorful
              spinner). Rotates a touch with the pull; gently pulses while working. */}
          <span
            className={cn(
              "relative flex h-9 w-9 items-center justify-center rounded-full bg-secondary/60 ring-1 ring-border/50",
              refreshing && "motion-safe:animate-pulse",
            )}
            style={{ transform: `rotate(${pull * 2}deg)` }}
          >
            <span className="block [filter:grayscale(1)]" style={{ opacity: 0.3 + pullProgress * 0.45 }}>
              <FrenzLogo size={18} />
            </span>
          </span>
        </div>
      </div>

      {/* Realtime "new posts" pill */}
      <AnimatePresence>
        {freshCount > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="pointer-events-none sticky top-[calc(4.5rem+var(--frenz-safe-top))] z-20 flex justify-center"
          >
            <button
              type="button"
              onClick={refreshTop}
              className="pointer-events-auto -mt-1 mb-3 flex min-h-11 items-center gap-1.5 rounded-full bg-frenz-violet px-4 text-sm font-bold text-white shadow-frenz-float"
            >
              <ArrowUp className="h-4 w-4" /> {freshCount} new {freshCount === 1 ? "post" : "posts"}
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* While you were away — suppressed in Quiet Mode (it's a catch-up/
          engagement nudge, exactly what Quiet Mode asks to reduce). */}
      <AnimatePresence>
        {away && !quietMode ? (
          <motion.div
            initial={{ opacity: 0, y: -8, height: 0 }}
            animate={{ opacity: 1, y: 0, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="mb-4 overflow-hidden"
          >
            <div className="relative overflow-hidden rounded-[22px] border border-frenz-line bg-frenz-card p-4 shadow-frenz-card">
              <button
                type="button"
                onClick={() => setAway(null)}
                aria-label="Dismiss"
                className="absolute right-3 top-3 text-muted-foreground transition hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Clock className="h-3.5 w-3.5" /> While you were away
              </p>
              <p className="mt-1 text-sm font-medium">
                {away.newPosts} new {away.newPosts === 1 ? "post" : "posts"} in the last {away.sinceHours}h
                {away.fromFollowing > 0 ? ` · ${away.fromFollowing} from people you follow` : ""}.
              </p>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Switching tabs (tap OR swipe) slides + crossfades the whole pane —
          `popLayout` takes the outgoing pane out of flow so it doesn't add
          height while both briefly overlap. Purely transform/opacity (GPU),
          and never delays the new content — it's already cached, so it
          appears instantly while the transition plays. */}
      <div className="relative">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={sort}
            data-feed-tab={sort}
            initial={{ opacity: 0, x: direction >= 0 ? 24 : -24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: direction >= 0 ? -24 : 24 }}
            // a return lands without the tab-slide: nothing moves under the reader while it settles
            transition={{ duration: instant ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            {switching ? (
              <FeedSkeleton count={3} />
            ) : stream.length === 0 && !error ? (
              <ZeroEmptyFeed sort={sort} deck={deck} />
            ) : (
              /*
                🔴 CONTINUOUS TIMELINE (owner, 2026-08-17 redesign spec): the
                uniform `space-y-4` gap that used to space every floating card
                apart evenly is gone — a `FeedPostCard` now supplies its own
                separation (a hairline `border-b`, see that component), so
                posts sit flush against each other with no visible gap, the
                border itself reading as the seam. `SparkCard` is deliberately
                NOT a timeline post — a distinct, gradient-tinted discovery
                card woven between posts on purpose — so it keeps its own
                vertical margin to stay visually set apart, same as before.
              */
              <div>
                <AnimatePresence initial={false}>
                  {composed.map((slot, index) =>
                    slot.type === "hilltopad" ? (
                      /*
                        Keyed on the post it follows, never on the index — the
                        same rule the note on `anchorId` below records. Removing
                        a post above must not change this unit's identity, or
                        React would unmount it and the loader would re-request
                        an ad the reader is already looking at.
                      */
                      <HilltopFeedAd key={`hilltop-${slot.anchorId}`} anchorId={slot.anchorId} />
                    ) : slot.type === "post" ? (
                      [
                        <FeedPostCard
                          key={slot.item.id}
                          item={slot.item}
                          reason={slot.reason}
                          onRemove={remove}
                          onOpen={openViewer}
                          priority={index < 2}
                          enter={!instant}
                          nextVideoSrc={nextVideoSrcById.get(slot.item.id)}
                        />,
                        slot.item.id === friendsPromptAfter ? <FriendsPromptMark key="friends-prompt" enabled={!quietMode} /> : null,
                      ]
                    ) : slot.type === "ad" ? (
                      /*
                        🔴 KEYED ON `anchorId`, NEVER ON THE INDEX OR THE
                        ORDINAL (2026-08-24). `anchorId` is the id of the post
                        this slot follows, so hiding/muting a post ABOVE it does
                        not change this slot's React identity. An index or an
                        `feed-ad-N` ordinal would renumber on every removal,
                        React would unmount and remount each slot below, and
                        every visible ad would reload — the reinitialisation the
                        brief's §10 prohibits.

                        The component itself renders nothing but a reserved box
                        until the reader is within ~600px; see feed-ad-slot.tsx.
                      */
                      <FeedAdSlot key={`ad-${slot.anchorId}`} slotId={slot.slotId} />
                    ) : (
                      <div key={slot.card.id} className="my-4 first:mt-0">
                        <SparkCard card={slot.card} />
                      </div>
                    ),
                  )}
                </AnimatePresence>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Loader / sentinel */}
      {error ? (
        <div className="mt-4 flex flex-col items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/5 p-6 text-center">
          <AlertCircle className="h-6 w-6 text-red-400" />
          <p className="text-sm text-muted-foreground">Couldn&apos;t load the feed.</p>
          <button
            type="button"
            onClick={() => fetchPage(sort, items.length, items.length === 0)}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          >
            Try again
          </button>
        </div>
      ) : (
        <>
          <div ref={sentinel} aria-hidden className="h-px" />
          {loading ? (
            <div className="mt-6" aria-hidden>
              <FeedSkeleton count={2} />
            </div>
          ) : null}
          {nextOffset === null && stream.length > 0 && !switching ? (
            <div className="py-6">
              <ContinueInReels onOpen={openReelsInPlace} />
            </div>
          ) : null}
        </>
      )}
      </div>{/* end max-w-2xl reading column */}

      {viewerReady ? (
        <PostViewer
          item={viewer?.item ?? null}
          startWithComments={viewer?.comments ?? false}
          onClose={() => setViewer(null)}
        />
      ) : null}
      {imageReady && image && !viewerChunksReady ? <ImageOpenFallback item={image} startIndex={imageStartIndex} /> : null}
      {imageReady ? (
        <ImageViewer
          item={image}
          startIndex={imageStartIndex}
          autoOpenComments={imageAutoComments}
          onClose={() => setImage(null)}
        />
      ) : null}

      {/* Instant, in-place full reels experience (For You / Following tabs), nav
          visible, seeded on the tapped video — closes via state (no navigation). */}
      {reel && videos.length ? (
        <ReelsFeed
          initialItems={videos}
          initialOffset={nextOffset}
          startId={reel.startId}
          startSlideIndex={reel.startSlideIndex}
          commentsId={reel.commentsId}
          onClose={() => setReel(null)}
        />
      ) : null}
    </section>
  );
}

/**
 * Zero Empty Feed (exclusive #10): the feed is never blank. When there's nothing
 * to rank, we surface clearly-labelled discovery cards so there's always a next
 * step — creators, friends and trending downloads.
 */
function ZeroEmptyFeed({
  sort,
  deck,
}: {
  sort: HomeFeedSort;
  deck: ReturnType<typeof buildSparkDeck>;
}) {
  const heading =
    sort === "following" ? "Follow creators to fill this feed" : "Your feed is warming up";
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-dashed border-border/70 p-8 text-center">
        <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-primary">
          <Compass className="h-6 w-6" />
        </span>
        <p className="text-sm font-semibold">{heading}</p>
        <p className="mt-1 text-sm text-muted-foreground">Here&apos;s where to start</p>
      </div>
      {deck.map((card) => (
        <SparkCard key={card.id} card={card} />
      ))}
      <Link
        href="/explore"
        className="block rounded-2xl bg-frenz-violet px-5 py-3 text-center text-sm font-bold text-white"
      >
        Explore everything
      </Link>
    </div>
  );
}
