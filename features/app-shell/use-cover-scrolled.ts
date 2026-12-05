"use client";

import { useEffect } from "react";

/**
 * The top bar shows the cover wash ONLY at the top of the landing and /downloads (owner, 2026-11-27, screenshot of the
 * scrolled landing: "the header shouldn't paint the gradient on scroll or aside the landing or download page").
 *
 * 🔴 "At the top" means WHILE THE HERO'S COLOUR IS STILL BEHIND THE BAR (owner, 2026-11-28: "I meant when they scrolled
 * passed the hero section that has the gradient, not on every scroll down"). With the alive hero (.fz-fx) on the page,
 * the bar stays see-through until the hero's coloured part has scrolled up past the bar's bottom edge — then it turns
 * plain white. Without it (dark mode hides it, other surfaces have none) the old rule stands: plain once scrolled.
 *
 * Marks <html data-cover-scrolled> past that point and clears it above it — globals.css then paints the bar plain (and
 * gives it back its hairline). Only the two bars that carry the wash mount this (`active`). A passive listener that
 * touches the DOM only when the answer CHANGES; the switch point is measured once (and again on resize), never per
 * frame. The mark is removed on unmount, so a page without the wash never inherits it.
 */

/** The share of the hero's height that still carries colour — below it the hero has faded to white (globals.css mask). */
const COLOURED = 0.8;

/*
  🔴 NOTHING COVERS THE HERO WHILE IT SCROLLS (owner, 2026-11-29: "nothing should cover the header when scrolling until
  they have scrolled past the hero section to a white area which is the paste box, then it can smoothly take the white
  or theme header"). Over the hero the bar stays see-through; it turns plain when the paste box's top reaches the bar's
  bottom edge — the white card is under it at that moment, so the change is seamless (globals.css eases it).
*/
export function coverSwitchPoint(fx: { top: number; height: number } | null, barBottom: number, scrollY: number, cardTop?: number): number {
  if (!fx || fx.height <= 0) return 4;
  if (typeof cardTop === "number") return Math.max(4, Math.round(cardTop + scrollY - barBottom));
  return Math.max(4, Math.round(fx.top + scrollY + fx.height * COLOURED - barBottom));
}

/** What the switch reads from the page — the DOM in the hook, fakes in the test. */
export interface CoverPage {
  /** the hero layer's box, or null while it is not on the page */
  fx(): { top: number; height: number } | null;
  barBottom(): number;
  /** the paste box's top, when it is on the page */
  cardTop(): number | undefined;
  scrollY(): number;
}

/** The switch itself, pure: `check` on every scroll, `remeasure` on resize; `set` is called only when the answer changes. */
export function coverChecker(page: CoverPage, set: (scrolled: boolean) => void): { check(): void; remeasure(): void } {
  let scrolled = false;
  let at: number | null = null;
  /*
      🔴 2026-12-05 (owner, a PWA screen recording: "the top header turn white when scrolling" over the hero video). The
      bar lives in the (app) layout, so on /downloads it mounted — and measured — while the route's loading screen was
      still up: no hero, no paste box, so the switch point fell back to 4 px and was KEPT until a resize. The real page
      then arrived and the first few pixels of scroll turned the bar white over the video. Now a measurement taken before
      the hero exists is not kept, and the point is measured again whenever the bar is about to change (rare — never per
      frame), so a hero or a paste box that arrives or moves later is always the one the switch follows.
    */
  const measure = () => {
    const fx = page.fx();
    // no hero on the page yet (the loading screen): the plain rule for now, nothing kept, and asked again next time
    if (!fx) {
      at = null;
      return coverSwitchPoint(null, 0, 0);
    }
    // the paste box: where the white starts under the hero (owner, 2026-11-29)
    at = coverSwitchPoint(fx, page.barBottom(), page.scrollY(), page.cardTop());
    return at;
  };
  const check = () => {
    const y = page.scrollY();
    let now = y > (at ?? measure());
    if (now === scrolled) return;
    // about to change: confirm against a fresh measurement first
    now = y > measure();
    if (now === scrolled) return;
    scrolled = now;
    set(now);
  };
  return {
    check,
    remeasure: () => {
      at = null;
      check();
    },
  };
}

export function useCoverScrolled(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    const rect = (sel: string) => document.querySelector<HTMLElement>(sel)?.getBoundingClientRect();
    const { check, remeasure } = coverChecker(
      {
        fx: () => {
          const r = rect(".fz-fx");
          return r ? { top: r.top, height: r.height } : null;
        },
        barBottom: () => rect("[data-app-topbar], .fz-cover-bar")?.bottom ?? 64,
        cardTop: () => rect("#download")?.top,
        scrollY: () => window.scrollY,
      },
      (on) => root.toggleAttribute("data-cover-scrolled", on),
    );
    check();
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", remeasure, { passive: true });
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", remeasure);
      root.removeAttribute("data-cover-scrolled");
    };
  }, [active]);
}
