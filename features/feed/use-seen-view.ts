"use client";

import { recordView } from "@/lib/media/video-coordinator";

/**
 * A post counts as VIEWED once it has really been seen: at least half of it on screen (or, for a card taller than the
 * phone, half the screen filled by it) for one continuous second while the page is visible. The same rule as an ad
 * impression.
 *
 * Owner, 2026-11-06: "the view count only counts self view and not other users' view on video or image". Only two
 * things recorded a view: a video STARTING to play in the feed or Reels, and opening the post page. So a photo seen in the
 * feed never counted, and neither did a video whose autoplay the phone blocked (Low Power Mode, data saver). The owner's
 * own views counted because they open their own posts' pages.
 *
 * Loaded by the card AFTER paint, as its own small chunk (`import()` in feed-post-card.tsx), so the feed's cold-entry
 * weight budget (lib/perf/budget.test.ts) carries none of it. `recordView` sends each post once per page session, and
 * the database keeps one view per person per post per day, so scrolling past again never inflates a count. One
 * observer per card, disconnected after its one view. Returns the cleanup.
 */
export function watchSeen(el: Element, postId: string): () => void {
  if (typeof IntersectionObserver === "undefined") return () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  const seen = (e: IntersectionObserverEntry) =>
    e.isIntersecting && (e.intersectionRatio >= 0.5 || e.intersectionRect.height >= window.innerHeight * 0.5);
  const obs = new IntersectionObserver(
    ([entry]) => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (!entry || !seen(entry) || document.visibilityState !== "visible") return;
      timer = setTimeout(() => {
        recordView(postId);
        obs.disconnect();
      }, 1000);
    },
    { threshold: [0, 0.25, 0.5, 0.75] },
  );
  obs.observe(el);
  return () => {
    if (timer) clearTimeout(timer);
    obs.disconnect();
  };
}
