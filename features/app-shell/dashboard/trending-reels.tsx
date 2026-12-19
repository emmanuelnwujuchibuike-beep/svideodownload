"use client";

import {
  Flame,
  Play,
} from "lucide-react";
import { VerifiedTick } from "@/components/badges/identity-badges";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { FadeImage } from "@/features/ui/fade-image";

import { ModuleIconBadge } from "@/components/icons/module-icon-badge";
import { useQuery } from "@/features/data";
import { getActions } from "@/lib/sdk/browser-actions";
import type { FeedItem } from "@/lib/social/home-feed";
import { formatCompactNumber } from "@/lib/utils";

// On tap only (2026-10-16, /home weight): the whole Reels engine was in /home's first
// load through this import. Same split and black first frame as smart-feed.tsx.
const ReelsFeed = dynamic(() => import("@/features/reels/reels-feed").then((m) => m.ReelsFeed), {
  ssr: false,
  loading: () => <div className="fixed inset-0 z-[85] bg-black" aria-hidden />,
});

const FALLBACK = ["from-rose-500 to-fuchsia-600", "from-sky-500 to-blue-600", "from-violet-500 to-purple-600", "from-amber-500 to-orange-600", "from-emerald-500 to-teal-600"];

/**
 * Trending Reels rail — genuinely hot reels (hot_score, not just newest),
 * autoplaying in view; tap to open.
 *
 * Desktop/tablet only (owner: mobile home-page load speed + battery). Mobile
 * users get the same entry point via the now-more-prominent Reels nav button
 * instead. Gated with a JS viewport check (not just CSS `hidden`) so mobile
 * genuinely skips the client-side cost this rail carries — the revalidation
 * fetch (`enabled: isDesktop` below) AND the up-to-8 autoplaying <video>
 * elements with their own IntersectionObservers never mount at all, rather
 * than mounting hidden and still paying for it.
 */
export function TrendingReels({ initialItems }: { initialItems?: FeedItem[] }) {
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    setIsDesktop(mq.matches);
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const { data, isLoading } = useQuery<FeedItem[]>(
    "home-feed:reels",
    async () => {
      try {
        // The Reels product's OWN feed — since the feed/reels split,
        // /api/home-feed excludes reels, so revalidating against it emptied
        // this rail (the "shows then disappears" bug). If a revalidation
        // errors or comes back empty, keep whatever we're already showing
        // instead of vanishing the section.
        const d = await getActions().action<{ items: FeedItem[] }>("/api/reels", { method: "GET", query: { sort: "trending", limit: 15 } });
        const fresh = (d.items ?? []).filter((i) => i.mediaKind === "video").slice(0, 8);
        return fresh.length > 0 ? fresh : (initialItems ?? []);
      } catch {
        return initialItems ?? [];
      }
    },
    { initialData: initialItems, enabled: isDesktop },
  );
  const [startId, setStartId] = useState<string | null>(null);
  // Cached-first: instant on return visits, silently revalidated in the background.
  const items = isLoading ? null : data ?? [];
  if (!isDesktop) return null;
  if (items !== null && items.length === 0) return null;

  return (
    <section className="mt-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <ModuleIconBadge icon={Flame} />
          Trending Reels
        </h2>
        <Link href="/reels" className="text-xs font-semibold text-primary hover:underline">View all</Link>
      </div>

      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items === null
          ? Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="aspect-[9/14] w-36 shrink-0 rounded-2xl bg-secondary shimmer" />
            ))
          : items.map((item, i) => (
              // Opens the full tabbed reels instantly in place (no navigation lag).
              <button
                key={item.id}
                type="button"
                onClick={() => setStartId(item.id)}
                className="group relative aspect-[9/14] w-36 shrink-0 overflow-hidden rounded-2xl text-left shadow-soft ring-1 ring-border/60 transition hover:-translate-y-1 hover:shadow-card"
              >
                {item.mediaUrl ? (
                  <RailVideo src={item.mediaUrl} poster={item.thumbnailUrl} />
                ) : item.thumbnailUrl ? (
                  <FadeImage src={item.thumbnailUrl} alt="" fill sizes="144px" className="object-cover transition duration-300 group-hover:scale-105" />
                ) : (
                  <span className={`absolute inset-0 bg-gradient-to-br ${FALLBACK[i % FALLBACK.length]}`} />
                )}
                <span className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
                <span className="absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/25"><Play className="h-5 w-5 fill-white text-white" /></span>
                </span>
                <span className="absolute inset-x-2 bottom-2 text-white">
                  <span className="flex items-center gap-1 text-xs font-semibold">
                    <span className="truncate">@{item.publisher.handle}</span>
                    {item.publisher.isVerified ? <VerifiedTick className="h-3 w-3 shrink-0" /> : null}
                  </span>
                  <span className="mt-0.5 line-clamp-1 text-[10px] text-white/80">{item.title}</span>
                  <span className="mt-1 inline-flex items-center gap-1 text-[10px] text-white/70"><Play className="h-2.5 w-2.5 fill-white" /> {formatCompactNumber(item.viewsCount)}</span>
                </span>
              </button>
            ))}
      </div>

      {startId && items ? (
        <ReelsFeed collection initialItems={items} initialOffset={null} startId={startId} onClose={() => setStartId(null)} />
      ) : null}
    </section>
  );
}

/**
 * Autoplaying rail tile: muted, looping, and only plays while actually on
 * screen (IntersectionObserver pauses off-screen tiles — battery/data). The
 * poster paints instantly; playback starts as soon as the tile is visible.
 */
function RailVideo({ src, poster }: { src: string; poster?: string | null }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (entry.isIntersecting) v.play().catch(() => {});
        else v.pause();
      },
      { threshold: 0.35 },
    );
    obs.observe(v);
    return () => {
      obs.disconnect();
      v.pause();
    };
  }, []);
  return (
    // eslint-disable-next-line jsx-a11y/media-has-caption
    <video
      ref={ref}
      src={src}
      poster={poster ?? undefined}
      muted
      loop
      playsInline
      // nothing loads until the card is on screen and plays (2026-10-06) — the poster covers it
      preload="none"
      className="absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-105"
    />
  );
}
