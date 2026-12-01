import { Megaphone } from "lucide-react";

import { DiscountBadge } from "@/features/downloads/discount-badge";
import { CUBE_CELL, CUBE_ICON, CubeFace } from "@/features/downloads/hero-tiles";
import { TapOnceLink } from "@/features/ui/tap-once-link";
import type { AdDiscount } from "@/lib/ads-platform/public-summary";
import { cn } from "@/lib/utils";

/**
 * "Advertise" — the advertiser's door, the last cube of the hero row (features/downloads/hero-tiles.tsx).
 *
 * History: 2026-10-09 fixed homes in the headers; 2026-10-15 "My ads" on a glass pill; 2026-10-25 the megaphone alone in
 * the top bar; 2026-11-29 it left both top bars for the row under the paste box as a violet pill reading "Advertise on
 * Frenz" (owner: "on the ad button only write advertise on Frenz"); 2026-12-01 (owner) a cube like the Aurum dashboard's
 * quick actions with ONE word under it — "Advertise". The full name stays as the link's accessible name and the longer
 * line as its tooltip.
 *
 * The discount tag (owner, 2026-11-29: "put a 50% off discount on it … so they know there's a discount") shows ONLY a
 * real, live promotion's percentage (lib/ads-platform/public-summary.ts getAdDiscount — Admin → Ads → Self-serve rules →
 * Promotions); with none live there is no tag. A number nobody can buy at is never shown. It sits on the cube's corner.
 *
 * It still opens /advertise/campaigns, for every visitor (owner, 2026-10-30 — lib/auth/app-only-paths.ts). The shared
 * TapOnceLink answers the first tap at once — pressed, the cell shrinks on that frame — and the route is warmed once the
 * page is idle.
 */
/** The tooltip only — the visible word is just "Advertise" (owner, 2026-12-01). */
export const ADVERTISE_LINE = "Show your business and brand to all Frenzsave audience during Downloads";

export function PromoteButton({ className, discount = null }: { className?: string; discount?: AdDiscount | null }) {
  const pct = discount && discount.percent > 0 ? Math.min(90, Math.round(discount.percent)) : null;
  return (
    <TapOnceLink href="/advertise/campaigns" prefetch={false} warmOnIdle spinner={false} data-track="advertise_clicked" aria-label="Advertise on Frenz" title={ADVERTISE_LINE} className={cn(CUBE_CELL, className)}>
      <CubeFace label="Advertise" icon={<Megaphone {...CUBE_ICON} aria-hidden />}>
        {/* the live discount: a bright badge on the cube's corner — the first thing seen */}
        {pct ? <DiscountBadge percent={pct} endsAt={discount?.endsAt ?? null} /> : null}
      </CubeFace>
    </TapOnceLink>
  );
}
