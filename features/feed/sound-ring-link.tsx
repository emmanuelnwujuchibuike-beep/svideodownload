"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

/** How long a reel must be the one on screen before its sound is warmed — a swipe past never asks. */
const WARM_AFTER_MS = 700;
/** How long a reel must be the one PLAYING before its sound page is prefetched — never while scrolling. */
const PREFETCH_AFTER_MS = 2500;

/**
 * The reel's spinning sound ring as a link that opens INSTANTLY (owner, 2026-10-30: "the sound button is supposed to
 * warm and prefetch so it opens instantly on click").
 *
 * 🔴 NEVER PREFETCHED WHILE SCROLLING (owner, 2026-10-31: "videos in feed and reels take time to autoplay on scroll — it
 * should never load video while scrolling, everything should be playing at instant"). This used to be a
 * `<Link prefetch>` from the first paint — a FULL prefetch of a dynamic page, a server render plus its payload, for
 * every reel near the screen. A swipe through Reels fired one per reel, right against the video the swipe landed on.
 * Now the sound page is prefetched only once its reel has been the one playing for a moment, and in full the moment a
 * finger lands on the ring — the tap still opens it at once, and a swipe past costs nothing.
 *
 *   · a reel without a sound yet (before 0308, or one whose sound wasn't made at publish): once it has been the ACTIVE
 *     reel for a moment, its original sound is made (POST /api/sounds/from-post/[id], lib/social/original-sound.ts) and
 *     the ring becomes that link. Reels scrolled past never ask, so nothing is made for them;
 *   · until then — or for a post whose audio can't be a sound — the ring is a plain link to the same route's redirect,
 *     which lands on the sound page or the creator's profile, as before.
 */
export function SoundRingLink({ postId, soundId, active, label, children }: { postId: string; soundId: string | null; active: boolean; label: string; children: ReactNode }) {
  const router = useRouter();
  const [warmed, setWarmed] = useState<string | null>(null);
  const href = soundId ? `/sound/${soundId}` : warmed ? `/sound/${warmed}` : null;

  useEffect(() => {
    if (soundId || warmed || !active) return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      fetch(`/api/sounds/from-post/${postId}`, { method: "POST" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { soundId?: string | null } | null) => {
          if (!cancelled && j?.soundId) setWarmed(j.soundId);
        })
        .catch(() => {});
    }, WARM_AFTER_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [postId, soundId, warmed, active]);

  // the reel on screen, settled: its sound page is fetched quietly (the light prefetch — no server render of the data)
  useEffect(() => {
    if (!href || !active) return;
    const t = window.setTimeout(() => router.prefetch(href), PREFETCH_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [href, active, router]);

  if (href) {
    return (
      <Link
        href={href}
        prefetch={false}
        onPointerDown={() => router.prefetch(href, { kind: "full" } as unknown as Parameters<typeof router.prefetch>[1])}
        aria-label={label}
        className="block"
      >
        {children}
      </Link>
    );
  }
  return (
    <a href={`/api/sounds/from-post/${postId}`} aria-label={label} className="block">
      {children}
    </a>
  );
}
