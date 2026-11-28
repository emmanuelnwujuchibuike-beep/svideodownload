"use client";

import { useEffect } from "react";

/**
 * The top bar shows the cover wash ONLY at the top of the landing and /downloads (owner, 2026-11-27, screenshot of the
 * scrolled landing: "the header shouldn't paint the gradient on scroll or aside the landing or download page").
 *
 * Marks <html data-cover-scrolled> once the page has left the top, and clears it at the top again — globals.css then
 * paints the bar plain (and gives it back its hairline). Only the two bars that carry the wash mount this (`active`),
 * so no other page runs it. A passive listener that touches the DOM only when the answer CHANGES — no per-frame style
 * writes, no layout reads beyond scrollY — so scrolling stays as cheap as before. The mark is removed on unmount, so a
 * page without the wash never inherits it.
 */
export function useCoverScrolled(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    let scrolled = false;
    const check = () => {
      const now = window.scrollY > 4;
      if (now === scrolled) return;
      scrolled = now;
      root.toggleAttribute("data-cover-scrolled", now);
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => {
      window.removeEventListener("scroll", check);
      root.removeAttribute("data-cover-scrolled");
    };
  }, [active]);
}
