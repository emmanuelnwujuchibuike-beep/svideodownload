/**
 * The videos the watch page steps through (owner 2026-12-18: Explore videos play instantly on tap). A screen that
 * shows videos (Explore, a topic) provides its list, in the order it shows them, through WatchListProvider; a tap
 * hands the list and the tapped video to the watch page, which takes it once.
 */
import { createContext, useContext } from "react";

import type { DiscoverVideo } from "./discover";

export const WatchList = createContext<DiscoverVideo[]>([]);
export const useWatchList = () => useContext(WatchList);

let pending: { startId: string; videos: DiscoverVideo[] } | null = null;

/** Only videos the app can play straight from their file; the tapped one first, then the ones after it. */
export function watchQueue(startId: string, list: DiscoverVideo[]): DiscoverVideo[] {
  const playable = list.filter((v) => !!v.mediaUrl);
  const at = playable.findIndex((v) => v.id === startId);
  return at < 0 ? [] : playable.slice(at);
}

export function setWatchQueue(startId: string, list: DiscoverVideo[]): void {
  pending = { startId, videos: watchQueue(startId, list) };
}

export function takeWatchQueue(): DiscoverVideo[] {
  const q = pending?.videos ?? [];
  pending = null;
  return q;
}
