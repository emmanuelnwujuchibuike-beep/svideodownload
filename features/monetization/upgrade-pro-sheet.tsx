"use client";

import { Check, Crown, Lock, Timer, X } from "lucide-react";
import { useEffect } from "react";

import { Portal } from "@/components/ui/portal";
import { UpgradeButton } from "@/features/monetization/upgrade-button";
import { useProOffer } from "@/features/monetization/use-pro-offer";
import { PRO_FEATURES } from "@/lib/monetization/plan-features";
import { formatCountdown } from "@/lib/monetization/sale";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE DAILY-LIMIT UPGRADE TO PRO — full screen, premium, straight to checkout
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-11-27: "make users who reach the daily limit see a full screen professional premium luxurious high end
 * upgrade to Pro with all Pro features and an Upgrade to Pro button that opens direct checkout, not the pricing page …
 * a Season 50% off … the initial Pro price set by admin and the discount price — the current price — showing, slashing
 * the old price … each time the card shows, a 12 hrs countdown on the bonus price saying ending soon … the countdown
 * resets every time it finishes."
 *
 *   · The page stays plain white (the standing rule for backgrounds); the luxury is the black-and-gold offer card, the
 *     type and the spacing.
 *   · The price shown is what checkout charges (Admin → Pricing); the original is crossed out beside it only when it is
 *     really higher, and the "% off" is worked out from those two numbers — never typed in (lib/monetization/sale.ts).
 *   · The countdown lives on this device and starts again when it ends (useProOffer — shared with the earn-credits card).
 *   · "Upgrade to Pro" is the same button the pricing page uses (UpgradeButton): checkout opens directly for a member;
 *     a guest signs up first.
 */
export function UpgradeProSheet({ onClose }: { onClose: () => void }) {
  const offer = useProOffer();

  // Escape closes; the page behind does not scroll
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <Portal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-pro-title"
        className="fixed inset-0 z-[150] overflow-y-auto overscroll-contain bg-white text-neutral-950 animate-in fade-in duration-200 motion-reduce:animate-none"
        style={{ paddingTop: "var(--frenz-safe-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="mx-auto flex min-h-full w-full max-w-md flex-col px-5 pb-8">
          <div className="flex justify-end pt-3">
            <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-full bg-neutral-100 text-neutral-600 active:scale-95">
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* the emblem and the headline */}
          <div className="mt-1 text-center">
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-[22px] bg-gradient-to-br from-amber-200 via-amber-400 to-amber-600 text-white shadow-[0_12px_30px_-10px_rgb(180_120_20/0.7)]">
              <Crown className="h-8 w-8" strokeWidth={2.2} />
            </span>
            <p className="mt-4 text-[12px] font-bold uppercase tracking-[0.22em] text-amber-700">Frenz Pro</p>
            <h1 id="upgrade-pro-title" className="mt-1.5 text-[27px] font-extrabold leading-[1.12] tracking-[-0.03em]">
              You&apos;ve reached today&apos;s free limit
            </h1>
            <p className="mx-auto mt-2 max-w-[20rem] text-[15px] leading-relaxed text-neutral-500">
              Go Pro and keep downloading — more every day, no ads in your way, and everything Pro unlocks.
            </p>
          </div>

          {/* the offer: the black-and-gold card */}
          <div className="mt-6 overflow-hidden rounded-[28px] bg-neutral-950 p-5 text-white shadow-[0_24px_50px_-24px_rgb(0_0_0/0.7)] ring-1 ring-amber-300/20">
            {offer?.showSale ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-gradient-to-r from-amber-200 to-amber-500 px-3 py-1 text-[12px] font-extrabold uppercase tracking-[0.08em] text-neutral-950">
                  {offer.sale.label} · {offer.off}% off
                </span>
                {offer.leftMs !== null ? (
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-amber-200" aria-live="off">
                    <Timer className="h-4 w-4" aria-hidden /> Ending soon <span className="font-mono tabular-nums text-white">{formatCountdown(offer.leftMs)}</span>
                  </span>
                ) : null}
              </div>
            ) : null}
            <div className={offer?.showSale ? "mt-4" : ""}>
              {offer ? (
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-[44px] font-extrabold leading-none tracking-[-0.04em]">{offer.price}</span>
                  <span className="text-[15px] font-semibold text-white/60">{offer.period}</span>
                  {offer.off !== null ? <s className="text-[18px] font-semibold text-white/45 decoration-amber-300/80 decoration-2">{offer.originalPrice}</s> : null}
                </p>
              ) : (
                <span className="block h-11 w-40 animate-pulse rounded-xl bg-white/10" aria-hidden />
              )}
              <p className="mt-1.5 text-[13px] text-white/55">Billed as shown · cancel anytime</p>
            </div>
          </div>

          {/* every Pro feature */}
          <h2 className="mt-7 text-[13px] font-bold uppercase tracking-[0.14em] text-neutral-400">Everything in Pro</h2>
          <ul className="mt-3 space-y-3">
            {PRO_FEATURES.map((f) => (
              <li key={f} className="flex items-start gap-3 text-[15px] leading-snug">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                  <Check className="h-3.5 w-3.5" strokeWidth={3} />
                </span>
                <span className="text-neutral-800">{f}</span>
              </li>
            ))}
          </ul>

          {/* straight to checkout — the pricing page's own button */}
          <div className="mt-8">
            <UpgradeButton
              plan="pro"
              className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-neutral-950 text-[16.5px] font-bold text-white shadow-[0_16px_30px_-14px_rgb(0_0_0/0.8)] transition active:scale-[0.98] disabled:opacity-60"
            >
              <Crown className="h-5 w-5 text-amber-300" /> Upgrade to Pro
            </UpgradeButton>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[12.5px] text-neutral-400">
              <Lock className="h-3.5 w-3.5" aria-hidden /> Secure checkout
            </p>
            <button type="button" onClick={onClose} className="mx-auto mt-2 block min-h-11 px-4 text-[14px] font-semibold text-neutral-500">
              Maybe later
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}
