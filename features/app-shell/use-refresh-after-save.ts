"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";

/**
 * After a setting is saved, the pages it changes must not keep showing the old version (owner, 2026-11-01: "it
 * changes when I left the app and came back — check for other things that have the same cache bug").
 *
 * next.config.ts keeps visited pages in the client router cache for 6 hours (`staleTimes`), so a page you saw before
 * saving (your profile, Home, the feed) is shown from that copy on the next tap until the app reloads. `router.refresh()`
 * clears that cache (and re-reads the current page). Debounced, so a row of quick toggles costs one refresh.
 */
export function useRefreshAfterSave(delayMs = 500): () => void {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      router.refresh();
    }, delayMs);
  }, [router, delayMs]);
}
