"use client";

import type { EligibleAd, FormatRules } from "@/lib/ads-platform/eligibility";
import { cn } from "@/lib/utils";

import { SelfAdBanner } from "./self-ad-banner";

/**
 * The paid card (CONTENT_BANNER, DOWNLOAD_RESULT_BANNER), laid out like the
 * advertiser's preview: the creative at its own ratio inside 320 × 500
 * (cardMediaBox, never cropped), then "Sponsored · sponsor", headline,
 * description and Visit. The box is reserved from the creative's stored size,
 * so the media arriving moves nothing. The row names it Sponsored, so the old
 * caption above the card is gone (it said the same thing twice).
 */
export function SelfAdCard({
  ads,
  rules,
  placement,
  page,
  feedFrame = false,
  wide = false,
  className,
}: {
  ads: readonly EligibleAd[];
  rules: FormatRules | null;
  placement: string;
  page: string;
  /** the feed: full width like a post (2026-10-24) — see SelfAdBanner's feedFrame */
  feedFrame?: boolean;
  /** the landing and download pages (owner, 2026-11-27: "expand the width of self ad slot") — the content column's width, up to 600 px */
  wide?: boolean;
  className?: string;
}) {
  if (!ads.length) return null;
  return (
    <aside className={cn(feedFrame ? "w-full" : wide ? "mx-auto w-full max-w-[600px]" : "mx-auto w-full max-w-[320px]", className)} aria-label="Sponsored">
      <SelfAdBanner ads={ads} rules={rules} placement={placement} page={page} variant="card" feedFrame={feedFrame} wide={wide && !feedFrame} />
    </aside>
  );
}
