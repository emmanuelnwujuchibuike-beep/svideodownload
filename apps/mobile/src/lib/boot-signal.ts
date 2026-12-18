/**
 * "The feed is ready to be seen": its first page is in and its first video has drawn a frame (or there is none to
 * wait for). The app loader holds until this, at most LOADER_FEED_WAIT_MS (lib/app-loader-rules.ts), so the feed
 * opens already playing, like TikTok. Once set it stays set for the life of the app.
 */
import { useSyncExternalStore } from "react";

let feedReady = false;
const listeners = new Set<() => void>();

export function markFeedReady(): void {
  if (feedReady) return;
  feedReady = true;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useFeedReady(): boolean {
  return useSyncExternalStore(subscribe, () => feedReady);
}
