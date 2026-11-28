"use client";

import { ChevronRight, Crown } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";

import { useProOffer } from "./use-pro-offer";
import { useShowAds } from "./use-show-ads";

/**
 * The Upgrade-to-Pro banner at the bottom of the download result card, under the Download button (owner, 2026-10-24:
 * "put the pro price there, don't cluster there with pro features writing, only show the upgrade to pro for ad free
 * and faster download, with more features across the app").
 *
 * One line, one price — the full list lives on /pricing and the Downloads page card (tired-of-ads.tsx).
 *
 * Wording is held to what Pro actually does (lib/monetization/plan-features.ts): Pro removes the ad BEFORE a download
 * (the reward gate), which is what makes the file arrive sooner. It does not speed the pipeline up and Pro still sees
 * the result-page ad, so the line says "no ads before your downloads", never a flat "ad-free" or "faster servers".
 *
 * `useShowAds()` with no placement is false for Pro and Business: a paying member never sees it.
 *
 * 🔴 THE PRO PRICE, SLASHED LIKE EVERYWHERE ELSE (owner, 2026-11-27: "the pricing on the result card is showing the
 * business price and no slashing"). It is the same offer the daily-limit sheet and the earn-credits card show
 * (useProOffer → GET /api/pricing): the Pro price members pay, the admin's original crossed out beside it, and the
 * season sale's % off while it is on. Never the Business price. Read only once a result appears (never at first paint —
 * the cold-entry budget); if the prices cannot be read, the banner shows no price rather than a made-up one.
 */
export function ResultProBanner({ className }: { className?: string }) {
  const { showAds, ready } = useShowAds();
  const show = ready && showAds;
  const offer = useProOffer(show);

  if (!show) return null;
  return (
    <Link
      href="/pricing"
      className={cn(
        "group flex items-center gap-3 rounded-2xl border border-violet-500/25 bg-gradient-to-r from-blue-600/[0.08] via-violet-600/[0.09] to-fuchsia-600/[0.08] px-3.5 py-3 transition hover:border-violet-500/45",
        className,
      )}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow-md shadow-violet-500/25">
        <Crown className="h-4 w-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-1.5 text-sm font-bold leading-tight">
          Upgrade to Pro
          {offer ? (
            <span className="font-semibold">
              <span aria-hidden>· </span>
              {offer.off !== null && offer.originalPrice ? (
                <>
                  <s className="font-medium text-muted-foreground" aria-label={`was ${offer.originalPrice}`}>{offer.originalPrice}</s>{" "}
                </>
              ) : null}
              <span className="text-violet-600 dark:text-violet-400">
                {offer.price}
                {offer.period}
              </span>
              {offer.showSale && offer.off !== null ? (
                <span className="ml-1.5 rounded-full bg-violet-600 px-1.5 py-0.5 text-[10.5px] font-bold text-white">-{offer.off}%</span>
              ) : null}
            </span>
          ) : null}
        </span>
        <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">No ads before your downloads, so files come faster — plus more across the app.</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}
