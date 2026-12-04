"use client";

import dynamic from "next/dynamic";

/**
 * The hero video code, split off every page's first load (lib/perf/budget.test.ts — the cold-entry ratchet). It is only
 * fetched where the videos are switched on: with them off (Admin → Landing → Hero videos), the landing, /downloads and
 * the Frenz AI page ship exactly the script they shipped before. Server-rendered where shown, so Poster 1 and the
 * control pill's space are in the first HTML.
 */
export const HeroVideoShowLazy = dynamic(() => import("./hero-video-show").then((m) => m.HeroVideoShow));

/** The pill + emblem row's own height while their script arrives — nothing below moves when they appear. */
export const HeroVideoControlsLazy = dynamic(() => import("./hero-video-controls").then((m) => m.HeroVideoControls), {
  loading: () => <div aria-hidden className="h-[3.9625rem]" />,
});

/** Behaviour only (renders nothing) — client-side. */
export const HeroSwipeLazy = dynamic(() => import("./hero-swipe").then((m) => m.HeroSwipe), { ssr: false });
