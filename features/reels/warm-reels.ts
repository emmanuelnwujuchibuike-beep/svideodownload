"use client";

import { useEffect } from "react";

import { afterPageLoad } from "@/features/app-shell/warm-routes";
import { isReelPrimed, primedReelItem, primeReelItem, warmReelDeck } from "@/features/reels/reel-prime-store";
import type { FeedItem } from "@/lib/social/home-feed";
import { prefetchStream, prefetchVideo } from "@/lib/media/prefetch-video";
import { streamHlsUrl } from "@/lib/media/stream";
import { isSlowConnection } from "@/lib/pwa/use-network-status";

/**
 * Get a grid's videos ready BEFORE they are tapped (owner, 2026-11-02: "videos in discovery should play instantly like
 * the history page … save media to local storage so it doesn't load each time … I don't want any loading of videos in
 * discovery page at all").
 *
 * What is prepared is the tapped item's DATA (the same /api/posts/:id/feed-item read the tap used to wait for) and the
 * deck's code — never video bytes: nothing here downloads or decodes a video, so nothing heats the phone. The tap then
 * opens the deck at once (in-place-reel-host.tsx reads the primed item) and the video starts streaming as it always has.
 *
 *  · After the page has loaded, never before first paint (afterPageLoad).
 *  · STRICTLY one request at a time, top tile first, with a pause between — never a burst.
 *  · At most WARM_REELS_MAX per grid (the first screen and a bit), never on a slow connection or with Data Saver.
 *  · Kept on the device (localStorage, ITEM_TTL_MS) so coming back to the page asks for nothing it already has.
 */
export const WARM_REELS_MAX = 9;
const GAP_MS = 400;
const STORE_KEY = "frenz:reel-items:v1";
/** Counts and the viewer's like/save state go stale; ten minutes keeps a return visit instant without showing old ones for long. */
export const ITEM_TTL_MS = 10 * 60 * 1000;
const STORE_MAX = 40;

type Stored = { at: number; item: FeedItem };

function readStore(): Record<string, Stored> {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, Stored>) : {};
  } catch {
    return {};
  }
}

function writeStore(store: Record<string, Stored>): void {
  try {
    const entries = Object.entries(store)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, STORE_MAX);
    localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* storage full or blocked — the in-memory copy still works this session */
  }
}

/** Items kept on the device and still fresh go straight into the in-memory store; returns the ids still to fetch. */
export function restoreFromDevice(ids: string[], now = Date.now()): string[] {
  const store = readStore();
  const missing: string[] = [];
  for (const id of ids) {
    const kept = store[id];
    if (kept && now - kept.at < ITEM_TTL_MS && kept.item?.id === id) primeReelItem(kept.item);
    else if (!isReelPrimed(id)) missing.push(id);
  }
  return missing;
}

export function keepReelItem(item: FeedItem): void {
  const store = readStore();
  store[item.id] = { at: Date.now(), item };
  writeStore(store);
}

/**
 * Warm a clip's opening bytes the way the player will fetch them (features/media/feed-video.tsx picks the source the
 * same way): a Stream clip by its HLS manifest + first segment, anything else by the MP4's first 2 MB.
 */
export function warmReelMedia(item: FeedItem): void {
  if (item.mediaKind !== "video") return;
  const hls = item.streamUid && !item.streamFailed && (item.streamReady !== false || !item.mediaUrl) ? streamHlsUrl(item.streamUid) : null;
  if (hls) prefetchStream(hls);
  else prefetchVideo(item.mediaUrl);
}

/** `media`: also warm each clip's opening bytes, one after another (the profile's first five — owner 2026-12-16). */
export function useWarmReels(ids: string[], opts: { media?: boolean } = {}): void {
  const key = ids.slice(0, WARM_REELS_MAX).join(",");
  const media = !!opts.media;
  useEffect(() => {
    if (!key || isSlowConnection()) return;
    let cancelled = false;
    const cancel = afterPageLoad(() => {
      warmReelDeck();
      const all = key.split(",");
      const todo = restoreFromDevice(all);
      void (async () => {
        // already on the device: its bytes can start at once
        if (media) for (const id of all) if (!todo.includes(id)) { const it = primedReelItem(id); if (it) warmReelMedia(it); }
        for (const id of todo) {
          if (cancelled) return;
          if (isReelPrimed(id)) continue;
          try {
            const res = await fetch(`/api/posts/${encodeURIComponent(id)}/feed-item`);
            if (res.ok) {
              const j = (await res.json()) as { item?: FeedItem };
              if (j.item && j.item.mediaKind === "video") {
                primeReelItem(j.item);
                keepReelItem(j.item);
                if (media) warmReelMedia(j.item);
              }
            }
          } catch {
            /* a warm-up is only a head start — the tap still fetches */
          }
          await new Promise((r) => setTimeout(r, GAP_MS));
        }
      })();
    });
    return () => {
      cancelled = true;
      cancel();
    };
  }, [key, media]);
}
