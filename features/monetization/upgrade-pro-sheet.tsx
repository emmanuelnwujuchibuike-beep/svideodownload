"use client";

import { Check, Crown, Lock, Timer, X } from "lucide-react";
import { useEffect } from "react";

import { Portal } from "@/components/ui/portal";
import { UpgradeButton } from "@/features/monetization/upgrade-button";
import { useProOffer } from "@/features/monetization/use-pro-offer";
import { LimitDeviceHelp } from "@/features/downloads/limit-device-help";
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
 *   · The page stays plain white (the standing rule for backgrounds); the luxury is the black offer card in the brand's
 *     violet (owner, 2026-11-29: "there is nothing like gold in the brand color" — no gold anywhere), the type and the
 *     spacing.
 *   · The price shown is what checkout charges (Admin → Pricing); the original is crossed out beside it only when it is
 *     really higher, and the "% off" is worked out from those two numbers — never typed in (lib/monetization/sale.ts).
 *   · The countdown lives on this device and starts again when it ends (useProOffer — shared with the earn-credits card).
 *   · "Upgrade to Pro" is the same button the pricing page uses (UpgradeButton): checkout opens directly for a member;
 *     a guest signs up first.
 */
export function UpgradeProSheet({ onClose, period = "day", history = false }: { onClose: () => void; period?: "day" | "week"; history?: boolean }) {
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
        /*
          🔴 ONE SCREEN, NO SCROLL (owner, 2026-11-27, screenshot of this sheet running past the bottom: "it shouldn't be
          scrollable, it should fit in one page screen unless on a small screen"). The sheet is exactly the screen's height
          (h-full under the safe areas) and laid out as a column: the headline, the offer card and the button keep their
          size; the feature list takes whatever is left and is the only part that scrolls — and only on a screen too short
          to hold it. Sizes step down on short screens (max-height queries) before that ever happens.
        */
        className="fixed inset-0 z-[150] overscroll-contain bg-white text-neutral-950 animate-in fade-in duration-200 motion-reduce:animate-none"
        style={{ paddingTop: "var(--frenz-safe-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="relative mx-auto flex h-full w-full max-w-md flex-col px-5 pb-4 [@media(max-height:700px)]:pb-3">
          <button type="button" onClick={onClose} aria-label="Close" className="absolute right-4 top-2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-neutral-100 text-neutral-600 active:scale-95">
            <X className="h-5 w-5" />
          </button>

          {/* the emblem and the headline */}
          <div className="shrink-0 pt-3 text-center [@media(max-height:700px)]:pt-2">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-[18px] bg-gradient-to-br from-frenz-blue to-frenz-violet text-white shadow-[0_12px_30px_-10px_hsl(var(--frenz-violet)/0.75)] [@media(max-height:700px)]:h-11 [@media(max-height:700px)]:w-11 [@media(max-height:700px)]:rounded-2xl">
              <Crown className="h-6 w-6 [@media(max-height:700px)]:h-6 [@media(max-height:700px)]:w-6" strokeWidth={2.2} />
            </span>
            <p className="mt-2 text-[11.5px] font-bold uppercase tracking-[0.22em] text-frenz-violet">Frenz Pro</p>
            <h1 id="upgrade-pro-title" className="mt-1 text-[25px] font-extrabold leading-[1.12] tracking-[-0.03em] [@media(max-height:700px)]:text-[22px]">
              {/* owner 2026-12-16: "on this device", and a "!" saying a second account carries the same limit */}
              {/* owner 2026-12-19: at the limit, History doesn't play — a hard warning to go Pro to watch it */}
              {history ? <>Upgrade to Pro to watch your History</> : period === "week" ? <>Weekly limit for free accounts reached on this device</> : <>You&apos;ve reached today&apos;s free limit on this device</>}
              <LimitDeviceHelp className="ml-1 -mt-1 text-neutral-500" />
            </h1>
            <p className="mx-auto mt-1.5 max-w-[21rem] text-[14px] leading-snug text-neutral-500">
              {history
                ? `You've reached ${period === "week" ? "this week's" : "today's"} free download limit, so your saved downloads are locked until it resets. Go Pro to watch them now and keep downloading.`
                : "Go Pro and keep downloading — more every day, no ads in your way, and everything Pro unlocks."}
            </p>
          </div>

          {/* the offer: the black card, the brand's violet */}
          <div className="mt-4 shrink-0 overflow-hidden rounded-[26px] bg-neutral-950 px-5 py-4 text-white shadow-[0_24px_50px_-24px_rgb(0_0_0/0.7)] ring-1 ring-frenz-violet/40 [@media(max-height:700px)]:mt-3 [@media(max-height:700px)]:py-3">
            {offer?.showSale ? (
              /* one row: the sale and its clock side by side, so the card does not grow a line on a phone */
              /* nothing is ever cut: on a narrow phone the clock drops under the pill instead */
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                <span className="shrink-0 whitespace-nowrap rounded-full bg-frenz-gradient-x px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-[0.06em] text-white">
                  {offer.sale.label} · {offer.off}% off
                </span>
                {offer.leftMs !== null ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-semibold text-white/80" aria-live="off">
                    <Timer className="h-3.5 w-3.5" aria-hidden /> Ending soon <span className="font-mono tabular-nums text-white">{formatCountdown(offer.leftMs)}</span>
                  </span>
                ) : null}
              </div>
            ) : null}
            <div className={offer?.showSale ? "mt-3" : ""}>
              {offer ? (
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-[40px] font-extrabold leading-none tracking-[-0.04em] [@media(max-height:700px)]:text-[34px]">{offer.price}</span>
                  <span className="text-[15px] font-semibold text-white/60">{offer.period}</span>
                  {offer.off !== null ? <s className="text-[18px] font-semibold text-white/45 decoration-frenz-violet decoration-2">{offer.originalPrice}</s> : null}
                </p>
              ) : (
                <span className="block h-11 w-40 animate-pulse rounded-xl bg-white/10" aria-hidden />
              )}
              <p className="mt-1 text-[12.5px] text-white/55">Billed as shown · cancel anytime</p>
            </div>
          </div>

          {/* every Pro feature — the one part that gives way: it scrolls only when the screen cannot hold it */}
          <h2 className="mt-3.5 shrink-0 text-[12px] font-bold uppercase tracking-[0.14em] text-neutral-400 [@media(max-height:700px)]:mt-3">Everything in Pro</h2>
          <ul data-pro-features="" className="mt-2 min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain [@media(max-height:700px)]:space-y-1.5">
            {PRO_FEATURES.map((f) => (
              <li key={f} className="flex items-start gap-2.5 text-[13.5px] leading-snug [@media(max-height:700px)]:text-[13px]">
                <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-frenz-violet/10 text-frenz-violet">
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
                <span className="text-neutral-800">{f}</span>
              </li>
            ))}
          </ul>

          {/* straight to checkout — the pricing page's own button, always on screen */}
          <div className="shrink-0 pt-3">
            <UpgradeButton
              plan="pro"
              className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-neutral-950 text-[16.5px] font-bold text-white shadow-[0_16px_30px_-14px_rgb(0_0_0/0.8)] transition active:scale-[0.98] disabled:opacity-60"
            >
              <Crown className="h-5 w-5 text-frenz-violet drop-shadow-[0_0_6px_hsl(var(--frenz-violet)/0.85)]" /> Upgrade to Pro
            </UpgradeButton>
            <div className="mt-1 flex items-center justify-center gap-3 text-[12.5px]">
              <span className="flex items-center gap-1.5 text-neutral-400">
                <Lock className="h-3.5 w-3.5" aria-hidden /> Secure checkout
              </span>
              <span aria-hidden className="text-neutral-300">·</span>
              <button type="button" onClick={onClose} className="min-h-10 px-1 text-[13.5px] font-semibold text-neutral-500">
                Maybe later
              </button>
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}
