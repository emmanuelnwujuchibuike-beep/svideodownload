"use client";

import { ChevronRight, Crown, Gift } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";

import { hasAuthCookie } from "@/lib/auth/has-auth-cookie";
import type { ProTrialOffer } from "@/lib/trial/pro-trial";

import { cn } from "@/lib/utils";

import { useTrialOffer } from "./use-trial-offer";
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
type TrialTrigger = ComponentType<{ offer: ProTrialOffer; className?: string; children: ReactNode }>;

/** The card's look, shared by Upgrade to Pro and Start free trial so neither stands out (owner 2026-12-01). */
const CARD = "group flex w-full items-center gap-3 rounded-2xl border border-violet-500/25 bg-gradient-to-r from-blue-600/[0.08] via-violet-600/[0.09] to-fuchsia-600/[0.08] px-3.5 py-3 text-left transition hover:border-violet-500/45";
const TILE = "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow-md shadow-violet-500/25";

export function ResultProBanner({ className }: { className?: string }) {
  const { showAds, ready } = useShowAds();
  const show = ready && showAds;
  const offer = useProOffer(show);
  /*
    Owner 2026-12-01: "the free trial button should be everywhere with pro button". The member's own trial offer (the
    same read the upgrade buttons use, signed-in free members only) and a Start free trial card under the Upgrade card,
    built exactly like it — same size, border, icon tile, title, line and arrow — from the trial's own chunk.
  */
  // signed in? the session cookie, read locally (never the auth client — the /home first-load budget)
  const user = ready && hasAuthCookie();
  const trial = useTrialOffer(show && !!user);
  const [Trial, setTrial] = useState<TrialTrigger | null>(null);
  useEffect(() => {
    if (!trial || Trial) return;
    let live = true;
    void import("@/features/monetization/pro-trial/trial-offer").then((m) => {
      if (live) setTrial(() => m.ProTrialTrigger);
    });
    return () => {
      live = false;
    };
  }, [trial, Trial]);

  if (!show) return null;
  const banner = (
    <Link
      href="/pricing"
      className={cn(CARD, trial && Trial ? null : className)}
    >
      <span className={TILE}>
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
  if (!trial || !Trial) return banner;
  return (
    <div className={cn("grid gap-2", className)}>
      {banner}
      <Trial offer={trial} className={CARD}>
        <span className={TILE}>
          <Gift className="h-4 w-4" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold leading-tight">Start free trial</span>
          <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
            {trial.durationDays} {trial.durationDays === 1 ? "day" : "days"} of Pro free. Verify your card to claim it, cancel anytime before.
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
      </Trial>
    </div>
  );
}
