"use client";

import { Crown, Timer } from "lucide-react";

import { UpgradeButton } from "@/features/monetization/upgrade-button";
import { useProOffer } from "@/features/monetization/use-pro-offer";
import { formatCountdown } from "@/lib/monetization/sale";

/**
 * "Go Pro" on a download that stopped at the daily limit (owner, 2026-11-29: "put the go pro button with the price and
 * discount price slashing the main price and with the countdown. The go pro button should open straight to pro").
 *
 * The same offer the full-screen Upgrade sheet shows (useProOffer — the price checkout charges, the admin's original
 * crossed out only when it is really higher, and this device's countdown), and the same button (UpgradeButton): checkout
 * opens directly for a member, a guest signs up first. Loaded only when a limit failure is on screen
 * (floating-progress.tsx, next/dynamic) — none of it rides on the landing's first load.
 *
 * 🔴 TWO ROWS, NEVER ONE (owner, 2026-11-29: "the picture is slashing off $48.99 which is not the real price and the $ and
 * the countdown are collapsed making it confusing, they shouldn't be in same row"): the countdown's digits ran into the
 * crossed-out price. Row 1 — the crown, "Go Pro" and the price with the original crossed out beside it. Row 2 — the
 * countdown alone, under a hairline.
 */
export function LimitGoPro() {
  const offer = useProOffer();
  const clock = offer?.showSale && offer.leftMs !== null ? offer.leftMs : null;
  return (
    // w-full: Go Pro takes the card's whole width, Retry goes under it
    <div className="w-full">
      <UpgradeButton
        plan="pro"
        className="flex w-full flex-col items-stretch rounded-2xl bg-neutral-950 px-4 py-3 text-left text-white shadow-[0_14px_28px_-14px_hsl(var(--frenz-violet)/0.7)] ring-1 ring-frenz-violet/40 transition active:scale-[0.98] disabled:opacity-60"
      >
        <span className="flex items-center gap-2.5">
          {/* the brand's violet, glowing — no gold anywhere (owner, 2026-11-29: "there is nothing like gold in the brand color") */}
          <Crown className="h-6 w-6 shrink-0 text-frenz-violet drop-shadow-[0_0_6px_hsl(var(--frenz-violet)/0.85)]" aria-hidden />
          <span className="whitespace-nowrap text-[17px] font-extrabold tracking-[-0.01em]">Go Pro</span>
          {offer ? (
            <span className="ml-auto flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="text-[19px] font-extrabold tabular-nums">{offer.price}</span>
              <span className="text-[12px] font-semibold text-white/60">{offer.period}</span>
              {offer.off !== null ? <s className="text-[13px] font-semibold text-white/50 decoration-frenz-violet decoration-2">{offer.originalPrice}</s> : null}
            </span>
          ) : (
            <span className="ml-auto h-6 w-24 animate-pulse rounded-md bg-white/10" aria-hidden />
          )}
        </span>
        {clock !== null ? (
          <span className="mt-2.5 flex items-center gap-1.5 whitespace-nowrap border-t border-white/10 pt-2 text-[12px] font-semibold text-white/75" aria-live="off">
            <Timer className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {offer?.off}% off · ends in <span className="font-mono tabular-nums text-white">{formatCountdown(clock)}</span>
          </span>
        ) : null}
      </UpgradeButton>
    </div>
  );
}
