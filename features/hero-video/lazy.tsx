"use client";

import dynamic from "next/dynamic";

/**
 * The hero's controls, split off every page's first load (lib/perf/budget.test.ts — the cold-entry ratchet). The hero
 * itself (hero-video-show.tsx) is NOT split any more (owner, 2026-12-04: "it shouldn't show purple when it hasn't loaded"):
 * a split frame drew nothing until its chunk arrived after a client navigation. It is a few hundred bytes; its engine
 * (hero-video-engine.ts) is the split part.
 */

/** The pill + emblem row's own height while their script arrives — nothing below moves when they appear. */
export const HeroVideoControlsLazy = dynamic(() => import("./hero-video-controls").then((m) => m.HeroVideoControls), {
  loading: () => <div aria-hidden className="h-[3.9625rem]" />,
});

/** Behaviour only (renders nothing) — client-side. */
export const HeroSwipeLazy = dynamic(() => import("./hero-swipe").then((m) => m.HeroSwipe), { ssr: false });
