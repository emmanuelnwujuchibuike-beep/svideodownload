"use client";

import dynamic from "next/dynamic";
import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";

import { openPlayerQueue } from "@/features/downloads/player-store";
import { afterPageLoad } from "@/features/app-shell/warm-routes";
import type { DownloadRecord, MediaKind } from "@/types";

const ReviewPlayerMount = dynamic(() => import("@/features/downloads/review-player-mount").then((m) => m.ReviewPlayerMount), { ssr: false });

/**
 * Explore and Discover videos open in the HISTORY viewer, in place (owner, 2026-11-05: "explore and discover pages load
 * videos statically like history and open viewer like history, but the avatar at the left should be the person who
 * post the video").
 *
 * Before: a tile was a link into the Reels deck, which fetched its own list on the tap — the load the owner saw. Now the
 * grid already holds everything the viewer needs (the media URL, the cover, the poster), so a tap hands the grid to the
 * History player's queue and it opens at once on the cover, the video streaming from our CDN. Swiping moves through
 * the same grid. The viewer's left avatar is the poster (DownloadRecord.post — features/downloads/download-player.tsx).
 *
 * The player's code is fetched once the page has LOADED (never during it), so the first tap does not wait for it.
 */

export interface QueueVideo {
  id: string;
  title: string;
  mediaKind: string;
  thumbnailUrl: string | null;
  mediaUrl: string | null;
  publisher?: { id?: string; handle: string; displayName: string; avatarUrl: string | null } | null;
  commentsCount?: number;
}

/** A published post as a viewer record — streamed from its own file, never a member's download. */
export function postRecord(v: QueueVideo): DownloadRecord | null {
  if (!v.mediaUrl || (v.mediaKind !== "video" && v.mediaKind !== "image")) return null;
  return {
    id: `post-${v.id}`,
    url: v.mediaUrl,
    directUrl: v.mediaUrl,
    platform: "generic",
    platformName: "Frenz",
    title: v.title,
    thumbnail: v.thumbnailUrl,
    formatId: "frenz-post",
    kind: v.mediaKind as MediaKind,
    qualityLabel: "",
    createdAt: Date.now(),
    favorite: false,
    post: { id: v.id, publisher: v.publisher ?? null, commentsCount: v.commentsCount ?? 0 },
  };
}

type Opener = (id: string) => boolean;
const QueueContext = createContext<Opener | null>(null);

/** The opener of the nearest grid, or null outside one (the tile then keeps its link). */
export function useVideoQueueOpener(): Opener | null {
  return useContext(QueueContext);
}

export function VideoQueue({ videos, children }: { videos: QueueVideo[]; children: ReactNode }) {
  const open = useMemo<Opener>(() => {
    return (id) => {
      const records: DownloadRecord[] = [];
      let start = -1;
      for (const v of videos) {
        const rec = postRecord(v);
        if (!rec) continue;
        if (v.id === id) start = records.length;
        records.push(rec);
      }
      if (start < 0) return false;
      openPlayerQueue(records, start);
      return true;
    };
  }, [videos]);

  // the viewer's code, after the page has loaded — so the first tap opens it without a wait
  useEffect(() => afterPageLoad(() => void import("@/features/downloads/download-player")), []);

  return (
    <QueueContext.Provider value={open}>
      {children}
      <ReviewPlayerMount />
    </QueueContext.Provider>
  );
}
