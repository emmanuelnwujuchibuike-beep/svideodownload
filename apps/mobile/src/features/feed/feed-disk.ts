/**
 * The feed lists on disk, so a cold start opens on the posts you last saw (owner 2026-12-18: "the app still loads the
 * loader and still loads the feed page when opening"). Read once at launch (the feed waits for it, and for the saved
 * sign-in); written a moment after each change. A saved list follows the same rule as one kept in memory: within
 * FEED_FRESH_MS it shows as it is; older, it shows while a fresh one loads behind it. Sign-out clears it.
 */
import { File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";

import { feedSnapshot, onFeedKept, restoreFeeds } from "./feed-cache";

const FILE_NAME = "frenz-feed-v1.json";
let hydrated = Platform.OS === "web";
const listeners = new Set<() => void>();

function file(): File {
  return new File(Paths.cache, FILE_NAME);
}

/** Read the saved lists (once). Never throws, never waits more than the read itself. */
export function hydrateFeeds(): Promise<void> {
  if (hydrated) return Promise.resolve();
  const done = () => {
    hydrated = true;
    listeners.forEach((l) => l());
  };
  return (async () => {
    try {
      const f = file();
      if (f.exists) restoreFeeds(JSON.parse(await f.text()));
    } catch {
      /* unreadable: start empty */
    }
  })().finally(done);
}

export function useFeedsHydrated(): boolean {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => hydrated,
  );
}

let timer: ReturnType<typeof setTimeout> | null = null;
if (Platform.OS !== "web") {
  onFeedKept(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      try {
        const f = file();
        if (!f.exists) f.create();
        void f.write(JSON.stringify(feedSnapshot())).catch(() => undefined);
      } catch {
        /* storage refused: the next change tries again */
      }
    }, 800);
  });
}

/** Sign-out: forget the saved lists too. */
export function forgetSavedFeeds(): void {
  try {
    const f = file();
    if (f.exists) f.delete();
  } catch {
    /* nothing to forget */
  }
}
