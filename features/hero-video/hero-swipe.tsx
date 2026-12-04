"use client";

import { useHeroSwipe } from "./use-hero-swipe";

/**
 * The landing / Download hero's swipe, attached to the words' area by its id. The area itself is a plain <div> in the
 * page (it holds the LCP heading, so it must never wait for a script); this behaviour arrives with the video chunk and
 * attaches the listeners (use-hero-swipe.ts). Renders nothing.
 */
export function HeroSwipe({ targetId }: { targetId: string }) {
  useHeroSwipe(targetId);
  return null;
}
