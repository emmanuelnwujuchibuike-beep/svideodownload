/**
 * Warm video players, ready before they're needed (owner 2026-12-18: "videos in Explore should play instantly on
 * tap and never load — never load on tap unless bad network"). A player is made — and starts fetching its video —
 * the moment a finger lands on a card (and for the top of Explore as soon as it's on screen), so by the time the
 * tap lifts and the watch page opens, the video is already buffered and simply starts. The pool holds at most
 * POOL_MAX players; the oldest one nothing is showing is released first.
 */
import { createVideoPlayer, type VideoPlayer } from "expo-video";
import { useEffect, useMemo } from "react";

/** Room for the feed's three warm cards, the Reels page either side, and a tapped Explore card. */
export const POOL_MAX = 6;

/**
 * A player handed out while a component renders isn't held until that component's effect runs. Until then it is
 * leased: the pool never releases it, or the component would set `muted` on a released player and the app would
 * crash ("Unable to find the native shared object", seen on cold start 2026-12-19). Effects run well inside this.
 */
export const LEASE_MS = 3000;

type Entry = { player: VideoPlayer; holds: number; at: number; leasedUntil: number };
const pool = new Map<string, Entry>();
let clock = 0; // a counter, not the time: the order players were last wanted in

function trim() {
  while (pool.size > POOL_MAX) {
    let victim: string | null = null;
    let oldest = Infinity;
    const now = Date.now();
    for (const [uri, e] of pool) if (e.holds === 0 && e.leasedUntil <= now && e.at < oldest) [victim, oldest] = [uri, e.at];
    if (!victim) return; // everything is on screen (or about to be): keep them all for now
    pool.get(victim)!.player.release();
    pool.delete(victim);
  }
}

/** A player for this video, made now if it isn't already (it starts fetching straight away). */
export function warmPlayer(uri: string): VideoPlayer {
  let e = pool.get(uri);
  if (!e) {
    const player = createVideoPlayer({ uri });
    player.loop = true;
    e = { player, holds: 0, at: ++clock, leasedUntil: Date.now() + LEASE_MS };
    pool.set(uri, e);
    trim();
  } else {
    e.at = ++clock;
    e.leasedUntil = Date.now() + LEASE_MS;
  }
  return e.player;
}

/** A page is showing this player: it won't be released until let go. */
export function holdPlayer(uri: string): VideoPlayer {
  const p = warmPlayer(uri);
  pool.get(uri)!.holds += 1;
  return p;
}

/** The page is gone: pause it and let the pool release it when it needs the room. */
export function letGoPlayer(uri: string): void {
  const e = pool.get(uri);
  if (!e) return;
  e.holds = Math.max(0, e.holds - 1);
  if (e.holds === 0) e.player.pause();
  trim();
}

/** How many pages are showing this video's player right now. */
export function holders(uri: string): number {
  return pool.get(uri)?.holds ?? 0;
}

/** For tests. */
export function poolSize(): number {
  return pool.size;
}

/**
 * The pooled player for a video, held while the component is on screen. The feed and Reels both use it, so tapping
 * a feed video opens Reels on the SAME player: already loaded, already playing, no second fetch (owner 2026-12-19:
 * "opening the reels should never load, it should warm up while the video plays in feed").
 */
export function usePooledPlayer(uri: string | null): VideoPlayer | null {
  const player = useMemo(() => (uri ? warmPlayer(uri) : null), [uri]);
  useEffect(() => {
    if (!uri) return;
    holdPlayer(uri);
    return () => letGoPlayer(uri);
  }, [uri]);
  return player;
}

/**
 * Change a player, never crashing the app if it was released under us: a player that is gone just doesn't play.
 * Every property set and play/pause on a pooled player goes through this.
 */
export function onPlayer(player: VideoPlayer, change: (p: VideoPlayer) => void): void {
  try {
    change(player);
  } catch {
    // released (or not ready): nothing to do; the card shows its poster
  }
}
