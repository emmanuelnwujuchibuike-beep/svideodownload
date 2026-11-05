"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { openPlayerQueue, usePlayerQueue } from "@/features/downloads/player-store";
import type { DownloadRecord } from "@/types";

const ReviewPlayerMount = dynamic(() => import("@/features/downloads/review-player-mount").then((m) => m.ReviewPlayerMount), { ssr: false });

/**
 * A post's own address (/p/[id], and its SEO canonical) opens the HISTORY viewer — there is no post page any more
 * (owner, 2026-11-05: "delete this page and route to this page should open a viewer like history and doesn't go to the
 * safe area and the bottom should be comment sheet").
 *
 * The first paint is the post's picture on black, inside the safe area, drawn by the server — so the address paints
 * at once and never shows a page. The History viewer then opens over it with the same picture (an album is its queue),
 * the poster's avatar on the left and the comment bar at the bottom (features/downloads/download-player.tsx). Closing
 * it goes back where the visitor came from, or to the poster's profile when they arrived from outside.
 */
export function PostRouteViewer({ records, cover, closeHref }: { records: DownloadRecord[]; cover: string | null; closeHref: string }) {
  const router = useRouter();
  const queue = usePlayerQueue();
  // true once the viewer has actually been seen OPEN — its queue is still empty on the first render
  const seenOpen = useRef(false);

  useEffect(() => {
    if (records.length > 0) openPlayerQueue(records, 0);
  }, [records]);

  // the viewer closed (its queue is gone after being open): leave the address too
  useEffect(() => {
    if (queue) {
      seenOpen.current = true;
      return;
    }
    if (!seenOpen.current) return;
    seenOpen.current = false;
    let cameFromHere = false;
    try {
      cameFromHere = !!document.referrer && new URL(document.referrer).origin === window.location.origin;
    } catch {
      /* an unreadable referrer is "from outside" */
    }
    if (cameFromHere && window.history.length > 1) router.back();
    else router.replace(closeHref);
  }, [queue, closeHref, router]);

  return (
    <div className="fixed inset-0 z-[84] bg-black">
      {cover && !queue ? (
        <div className="absolute inset-x-0 bottom-0 top-[var(--frenz-safe-top)] flex items-center justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- the post's own picture, painted before the viewer opens */}
          <img src={cover} alt="" className="max-h-full max-w-full object-contain" fetchPriority="high" />
        </div>
      ) : null}
      <ReviewPlayerMount />
    </div>
  );
}
