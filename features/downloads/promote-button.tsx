import { Megaphone } from "lucide-react";

import { DiscountBadge } from "@/features/downloads/discount-badge";
import { TapOnceLink } from "@/features/ui/tap-once-link";
import type { AdDiscount } from "@/lib/ads-platform/public-summary";
import { cn } from "@/lib/utils";

/**
 * "Advertise on Frenz" — the advertiser's door, beside "More from Frenz Studio" under the paste box (owner, 2026-11-29:
 * "remove the self ad button from the top header to this section where more on Frenz studio is … opposite the Frenz
 * studio button, they should be left and right. And the description on the ad button should be: advertise on Frenz.
 * Show your business and brand to all Frenzsave audience during Downloads").
 *
 * Solid, not glass (owner: "the buttons shouldn't be glass. It should be coloured or black or both, it just need to be
 * very visible and not cause visual noise"): the brand violet, white words; Studio beside it is black. Both are the
 * Studio pill's own size (owner: "it should be the size the Frenz studio button was"), and the pill says only
 * "Advertise on Frenz" (owner: "on the ad button only write advertise on Frenz"); the longer line is its tooltip.
 *
 * The discount tag (owner: "put a 50% off discount on it … so they know there's a discount") shows ONLY a real, live
 * promotion's percentage (lib/ads-platform/public-summary.ts getAdDiscount — Admin → Ads → Self-serve rules → Promotions); with none
 * live there is no tag. A number nobody can buy at is never shown.
 *
 * History: 2026-10-09 fixed homes in the headers; 2026-10-15 "My ads" on a glass pill; 2026-10-25 the megaphone alone in
 * the top bar; 2026-11-29 it left both top bars for this row, with its words back.
 *
 * It still opens /advertise/campaigns, for every visitor (owner, 2026-10-30 — lib/auth/app-only-paths.ts). The shared
 * TapOnceLink answers the first tap at once — pressed, the megaphone becomes a spinner on that frame — and the route is
 * warmed once the page is idle.
 */
/** The pill's tooltip only — its visible words are just "Advertise on Frenz" (owner, 2026-11-29). */
export const ADVERTISE_LINE = "Show your business and brand to all Frenzsave audience during Downloads";

export function PromoteButton({ className, discount = null }: { className?: string; discount?: AdDiscount | null }) {
  const pct = discount && discount.percent > 0 ? Math.min(90, Math.round(discount.percent)) : null;
  return (
    <TapOnceLink
      href="/advertise/campaigns"
      prefetch={false}
      warmOnIdle
      spinner={false}
      data-track="advertise_clicked"
      title={ADVERTISE_LINE}
      className={cn(
        "group relative inline-flex min-h-[40px] w-full min-w-0 items-center justify-center gap-[5px] whitespace-nowrap rounded-full px-2 py-2 text-[12px] font-semibold leading-none max-[380px]:text-[11.5px] max-[365px]:px-1.5 max-[365px]:text-[11px] touch-manipulation bg-[#6c3cf0] text-white no-underline shadow-[0_10px_24px_-14px_rgba(108,60,240,0.8)] transition active:scale-[0.98] data-[pending]:scale-[0.98] motion-reduce:transition-none",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frenz-violet focus-visible:ring-offset-2",
        className,
      )}
    >
      <Megaphone aria-hidden className="h-3.5 w-3.5 shrink-0 text-white group-data-[pending]:hidden" strokeWidth={2.4} />
      <span aria-hidden className="hidden h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-white border-t-transparent group-data-[pending]:inline-block motion-reduce:animate-none" />
      Advertise on Frenz
      {/* the live discount: a bright badge on the pill's corner — the first thing seen, and the pill keeps its size so the row
          stays one line on a phone */}
      {pct ? <DiscountBadge percent={pct} endsAt={discount?.endsAt ?? null} /> : null}
    </TapOnceLink>
  );
}
