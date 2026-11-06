"use client";

import { ArrowRight, Megaphone } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { loadAdInventory } from "@/features/monetization/ad-inventory-client";
import { usdc } from "@/lib/ads-platform/public-offer";
import { cn } from "@/lib/utils";

import { trackHouseEvent } from "./house-ad-events";

/**
 * Frenzsave's own ad (owner, 2026-11-06), for a slot no paid ad and no ad network filled. Words and a link only: no media,
 * no request of its own (the price rides on the inventory every ad page already reads). An impression is the same rule as a
 * paid ad's: at least half on screen for one continuous second, and once per mount.
 */
export function HouseAd({ slot, variant = "card", className }: { slot: string; variant?: "card" | "tile" | "reel"; className?: string }) {
  const el = useRef<HTMLAnchorElement | null>(null);
  const [from, setFrom] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    void loadAdInventory().then((inv) => {
      if (alive && typeof inv?.houseFromCents === "number") setFrom(inv.houseFromCents);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const node = el.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (timer) clearTimeout(timer);
        timer = null;
        if (!entry?.isIntersecting || document.visibilityState !== "visible") return;
        timer = setTimeout(() => {
          trackHouseEvent(slot, "impression");
          seen.disconnect();
        }, 1000);
      },
      { threshold: 0.5 },
    );
    seen.observe(node);
    return () => {
      if (timer) clearTimeout(timer);
      seen.disconnect();
    };
  }, [slot]);

  const headline = `Advertise your business here${from !== null ? ` from ${usdc(from)}/day` : ""}`;
  const reel = variant === "reel";
  const tile = variant === "tile";
  return (
    <Link
      ref={el}
      href="/advertise"
      prefetch={false}
      data-ad-slot={slot}
      data-ad-provider="house"
      onClick={() => trackHouseEvent(slot, "click")}
      className={cn(
        "flex flex-col justify-center no-underline",
        reel ? "h-full w-full items-center gap-3 bg-black px-8 text-center text-white" : tile ? "aspect-[3/4] gap-1.5 bg-secondary p-3 text-foreground sm:rounded-xl" : "min-h-[9rem] gap-2 rounded-2xl bg-secondary p-5 text-foreground",
        className,
      )}
    >
      <span className={cn("flex items-center gap-1.5 font-semibold text-muted-foreground", tile ? "text-[10.5px]" : "text-[12px]", reel && "text-white/70")}>
        <Megaphone className="h-3.5 w-3.5" aria-hidden /> Frenzsave Ads
      </span>
      <span className={cn("font-bold leading-snug tracking-[-0.01em]", tile ? "text-[13px]" : reel ? "text-[1.5rem]" : "text-[1.05rem]")}>{headline}</span>
      <span className={cn("inline-flex items-center gap-1 font-semibold", tile ? "text-[11.5px]" : "text-[13.5px]", reel ? "text-white" : "text-indigo-700 dark:text-indigo-300")}>
        Start a campaign <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      </span>
    </Link>
  );
}
