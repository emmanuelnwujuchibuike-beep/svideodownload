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

export function useCoverScrolled(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    let scrolled = false;
    let at: number | null = null;
    const measure = () => {
      const fx = document.querySelector<HTMLElement>(".fz-fx");
      const bar = document.querySelector<HTMLElement>("[data-app-topbar], .fz-cover-bar");
      const r = fx?.getBoundingClientRect();
      // the paste box: where the white starts under the hero (owner, 2026-11-29)
      const card = fx ? document.querySelector<HTMLElement>("#download")?.getBoundingClientRect().top : undefined;
      at = coverSwitchPoint(r ? { top: r.top, height: r.height } : null, bar?.getBoundingClientRect().bottom ?? 64, window.scrollY, card);
    };
    const check = () => {
      if (at === null) measure();
      const y = window.scrollY;
      const now = y > (at ?? 4);
      if (now === scrolled) return;
      scrolled = now;
      root.toggleAttribute("data-cover-scrolled", now);
    };
    const remeasure = () => {
      at = null;
      check();
    };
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
