"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";

import type { EligibleAd } from "@/lib/ads-platform/eligibility";

import { destinationHost } from "./self-ad-creative";

/** What /api/ads/og answers for a creative: the Open Graph card of the page the ad links to. */
export interface AdOg {
  title: string;
  description: string;
  image: string;
  siteName: string;
}

/**
 * The advertiser's page, read once per creative (CDN-cached for a day) when the History ad opens, so the card is
 * ready by the first right tap. null while unknown or when the page has no card — the ad's own words fill in.
 */
export function useAdOg(ad: EligibleAd, enabled: boolean): AdOg | null {
  const [og, setOg] = useState<AdOg | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void fetch(`/api/ads/og?cr=${encodeURIComponent(ad.cr)}`)
      .then((r) => (r.ok ? (r.json() as Promise<AdOg | null>) : null))
      .then((d) => {
        if (alive && d) setOg(d);
      })
      .catch(() => {
        /* the card shows the ad's own headline and picture instead */
      });
    return () => {
      alive = false;
    };
  }, [ad.cr, enabled]);
  return og;
}

/**
 * The History viewer ad's second page (owner, 2026-11-30: "first right tap on the history ad should show a visit
 * button and title and description with a cover of the website URL og image, all in full screen like the ad does and
 * then second right tap should swipe them all away to the next media, non should be a timer").
 *
 * Full screen over the ad: the advertiser page's og:image as the cover (the ad's own picture until it arrives, or when
 * the page has none), its title and description, and Visit. A tap on either side moves on to the next media; the
 * dialog around it still takes a swipe.
 */
export function AdVisitCard({
  ad,
  og,
  onVisit,
  onNext,
  topRight,
}: {
  ad: EligibleAd;
  og: AdOg | null;
  onVisit: () => void;
  /** a tap on either side moves on (the History viewer). Absent: the sides do nothing — the Download-complete pair closes only by its own X */
  onNext?: () => void;
  /** owner 2026-12-03: the end card of the Download-complete pair keeps the ad's close control in its corner */
  topRight?: React.ReactNode;
}) {
  const host = destinationHost(ad.url);
  const cover = og?.image || ad.thumb || (ad.mediaType === "image" || ad.mediaType === "slides" ? ad.media : "");
  const title = og?.title || ad.headline || ad.sponsor;
  const description = og?.description || ad.body || "";
  const initial = ad.sponsor.trim().charAt(0).toUpperCase() || "A";

  return (
    <div className="absolute inset-0 z-40 overflow-hidden bg-black text-white animate-in fade-in duration-150 motion-reduce:animate-none" data-ad-visit-card="">
      {cover ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cover} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-2xl" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={cover}
            alt=""
            className="absolute inset-x-0 top-[calc(var(--frenz-safe-top,env(safe-area-inset-top))+4.5rem)] mx-auto max-h-[46%] w-full object-contain px-4"
          />
        </>
      ) : null}
      <div className="absolute inset-0 bg-gradient-to-t from-black via-black/55 to-black/30" aria-hidden />

      {/* the brand, as on the ad's own top */}
      <div className="absolute inset-x-0 top-0 flex items-center gap-2.5 px-3 pt-[calc(var(--frenz-safe-top,env(safe-area-inset-top))+0.75rem)]">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-[15px] font-bold ring-2 ring-white" aria-hidden>
          {initial}
        </span>
        <div className="min-w-0 leading-tight">
          <p className="truncate text-[14px] font-bold">{ad.sponsor}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11.5px] font-medium text-white/80">
            <span className="rounded-[4px] bg-white px-1 py-px text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-black">Ad</span>
            {og?.siteName || host || "Sponsored"}
          </p>
        </div>
      </div>

      {/* either side moves on (the second tap) — under the words and the button */}
      {onNext ? (
        <>
          <button type="button" aria-label="Next" onClick={onNext} data-ad-next="left" className="absolute inset-y-0 left-0 z-10 w-[30%]" />
          <button type="button" aria-label="Next" onClick={onNext} data-ad-next="right" className="absolute inset-y-0 right-0 z-10 w-[30%]" />
        </>
      ) : null}
      {topRight ? <div className="absolute right-3 top-[calc(var(--frenz-safe-top,env(safe-area-inset-top))+0.75rem)] z-30">{topRight}</div> : null}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">
        <p className="line-clamp-3 text-[22px] font-bold leading-tight">{title}</p>
        {description ? <p className="mt-2 line-clamp-4 text-[14.5px] leading-snug text-white/85">{description}</p> : null}
        {host ? <p className="mt-2 truncate text-[12.5px] font-medium text-white/60">{host}</p> : null}
        <button
          type="button"
          onClick={onVisit}
          className="pointer-events-auto mt-4 flex min-h-[3.25rem] w-full items-center justify-between rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 text-[15px] font-semibold shadow-[0_10px_28px_-12px_rgba(99,102,241,0.95)] transition active:scale-[0.99] motion-reduce:active:scale-100"
        >
          <span className="truncate">{host ? `Visit ${host}` : "Visit"}</span>
          <ChevronRight className="h-5 w-5 shrink-0" aria-hidden />
        </button>
      </div>
    </div>
  );
}
