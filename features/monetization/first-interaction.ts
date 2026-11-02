"use client";

import { useEffect, useState } from "react";

/*
  Ads wait for the visitor's first scroll, tap or key (owner, 2026-11-01, Lighthouse on the live landing: LCP 10.1 s,
  CLS 0.14 — both the self-serve ad VIDEO under Batch download, painting at ~8 s as the biggest thing on the first
  screen and pushing the page down; ssstwitter.com scores LCP 1.0 s). Nothing is lost: almost every visitor scrolls
  or taps, and the ad then loads exactly as before. Page speed is measured until the first interaction, so an ad that
  waits for it can never be the page's largest paint again. Remembered for the visit: once anyone has interacted,
  every later slot (other pages, client navigations) loads at once.
*/
let interacted = false;
const waiters = new Set<() => void>();
const EVENTS = ["scroll", "pointerdown", "touchstart", "keydown", "wheel"] as const;

function fire() {
  if (interacted) return;
  interacted = true;
  for (const e of EVENTS) window.removeEventListener(e, fire, { capture: true } as EventListenerOptions);
  for (const w of waiters) w();
  waiters.clear();
}

export function useFirstInteraction(): boolean {
  const [done, setDone] = useState(interacted);
  useEffect(() => {
    if (interacted) {
      setDone(true);
      return;
    }
    if (waiters.size === 0) for (const e of EVENTS) window.addEventListener(e, fire, { capture: true, passive: true, once: true });
    const w = () => setDone(true);
    waiters.add(w);
    return () => {
      waiters.delete(w);
    };
  }, []);
  return done;
}
