"use client";

import { useEffect, useRef, useState } from "react";

import type { EligibleAd, FormatRules } from "@/lib/ads-platform/eligibility";
import { feedFrameStyle } from "@/features/media/feed-frame";
import { CARD_WIDE_MAX, cardMediaBox, RESULT_VIDEO_BOX, topStripStyle } from "@/lib/ads-platform/media-spec";
import { dwellSeconds, VIDEO_MIN_DWELL_SECONDS, VIDEO_STALL_SECONDS } from "@/lib/ads-platform/rotation";

/** How far outside the viewport a tile/card keeps its media mounted — about a screen, so scrolling meets a ready ad. */
/*
  🔴 WARM AHEAD, AND STAY WARM (owner, 2026-12-02: "the feed video ads should preload before it even reaches the next 2 so it opens
  instant … I never want to see a hang while scrolling"). The media mounts about two screens before it arrives and is let go only
  far past it (hysteresis) — scrolling away and back never rebuilds it, which was the hang: a fresh element, no bytes, on screen.
  The History grid's tiles keep shorter distances: many of them at once is what crashed that page on iPhone (2026-10-10).
*/
const MEDIA_MOUNT_MARGIN_PX = 1500;
const MEDIA_UNMOUNT_MARGIN_PX = 4000;
const TILE_MOUNT_MARGIN_PX = 600;
const TILE_UNMOUNT_MARGIN_PX = 1500;
import { creativeFailed, nextFromPool, recordShown } from "@/lib/ads-platform/serving-state";
import { cn } from "@/lib/utils";

import type { AdView } from "../ad-events-client";
import { visitAd } from "./ad-detail-store";
import { SelfAdCreative } from "./self-ad-creative";

/**
 * A rotating paid banner — the 32 px top strip, the 320×200 content card and
 * the square History-grid tile.
 *
 * 🔴 The rotation is LOCAL. The pool (up to the format's slot count, 10 by
 * default) arrived once with the cached payload; every `rotationSeconds` (the
 * admin's number, 5 s by default) this moves an index. ONE `setTimeout` at a
 * time, no interval, and never a request — `rotation.test.ts` scans for it.
 *
 *   · the timer stops while the tab is hidden and on unmount
 *   · only the CURRENT creative's media is fetched; the next one is warmed
 *     only when it is an image (a video is never preloaded)
 *   · a creative that fails is skipped at once and the rotation continues
 *   · reduced motion keeps the swap but drops the cross-fade
 *   · 0205 (owner, 2026-10-09): coming back to the app moves a timed banner on
 *     at once ("top banner rotates every 15 seconds or every time the user
 *     comes back to the app")
 *   · a format WITHOUT a timer (the download result card) shows a different ad
 *     each time it mounts — every download — never the one shown last
 */
export function SelfAdBanner({
  ads,
  rules,
  placement,
  page,
  variant,
  startAt = 0,
  feedFrame = false,
  wide = false,
  className,
}: {
  ads: readonly EligibleAd[];
  rules: FormatRules | null;
  placement: string;
  page: string;
  /** The landing and download pages' wider card (owner, 2026-11-27) — CARD_WIDE_MAX instead of 320 × 500. */
  wide?: boolean;
  /** "tile" = a square History-grid tile, dressed like a download beside it */
  variant: "strip" | "card" | "tile";
  /** where in the pool this unit starts, so several tiles on one page differ */
  startAt?: number;
  /**
   * The feed card (owner, 2026-10-24: "make the feed ads to be full width like posts"): the card is the feed's full
   * width with square corners, and the creative sits in the SAME frame a post's media does (features/media/feed-frame.ts)
   * — its own shape, a tall one capped at 7 : 6 and filling the frame like a post.
   */
  feedFrame?: boolean;
  className?: string;
}) {
  const seconds = rules?.rotationSeconds ?? null;
  // Per-show formats start on the ad after the one this placement showed last (persisted across visits).
  // `startAt` offsets either start, so several History-grid tiles on one page differ.
  // 2026-10-10: a ROTATING placement also starts after the creative it showed last. It used to start at
  // the first ad on every mount, so the top banner showed the same creative on every page view and entry.
  const [index, setIndex] = useState(() => {
    const pick = nextFromPool(placement, ads.filter((a) => !creativeFailed(a.cr)));
    const at = pick ? ads.filter((a) => !creativeFailed(a.cr)).indexOf(pick) : 0;
    return (at < 0 ? 0 : at) + startAt;
  });
  const [, bump] = useState(0);
  const viewRef = useRef<AdView | null>(null);

  /*
    🔴 THE HISTORY CRASH (owner, 2026-10-10: "the history page always crashes when a
    video ad shows or when an ad rotates"). The History grid puts an ad tile after
    every 3 downloads, and every tile mounted its own <video> of the full creative
    and its own rotation timer — measured with 60 items: 19 tiles, 19 <video>
    elements of a 1920x1080 file at once, each remounted on every rotation. iOS
    Safari kills a tab holding that much video. Now a tile or card holds its MEDIA
    only while it is within about a screen of the viewport, and rotates only while
    visible; off-screen it keeps its box with a light sponsor placeholder. The top
    strip is always on screen and is unaffected.
  */
  const hostRef = useRef<HTMLAnchorElement | null>(null);
  const [inView, setInView] = useState(variant === "strip");
  useEffect(() => {
    if (variant === "strip") return;
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const tile = variant === "tile";
    // mount when near …
    const near = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) setInView(true);
      },
      { rootMargin: `${tile ? TILE_MOUNT_MARGIN_PX : MEDIA_MOUNT_MARGIN_PX}px 0px` },
    );
    // … and let go only when FAR — a scroll back never finds it rebuilt
    const far = new IntersectionObserver(
      ([e]) => {
        if (e && !e.isIntersecting) setInView(false);
      },
      { rootMargin: `${tile ? TILE_UNMOUNT_MARGIN_PX : MEDIA_UNMOUNT_MARGIN_PX}px 0px` },
    );
    near.observe(el);
    far.observe(el);
    return () => {
      near.disconnect();
      far.disconnect();
    };
  }, [variant]);
  // rotation runs only while the ad is really on screen — never swapping in a cold creative while it is away
  const [onScreen, setOnScreen] = useState(variant === "strip");
  useEffect(() => {
    if (variant === "strip") return;
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setOnScreen(true);
      return;
    }
    const io = new IntersectionObserver(([e]) => setOnScreen(!!e?.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [variant]);

  const live = ads.filter((a) => !creativeFailed(a.cr));
  const count = live.length;
  const current = count ? live[index % count]! : null;
  // 2026-10-10: how long THIS creative stays (pictures ≥5 s, videos ≥10 s — lib/ads-platform/rotation.ts),
  // and for a video, whether it has actually started playing yet
  const dwell = dwellSeconds(current?.mediaType, seconds);
  const [playingCr, setPlayingCr] = useState<string | null>(null);
  const waitingForPlay = current?.mediaType === "video" && playingCr !== current.cr;

  // Remember what this placement showed, so its NEXT mount (the next download, page view or entry) starts after it.
  useEffect(() => {
    if (!current) return;
    recordShown(placement, current.cr);
  }, [current, placement]);

  useEffect(() => {
    // an off-screen ad does not rotate
    if (count <= 1 || !dwell || !inView || !onScreen) return;
    // a video that has not started yet gets VIDEO_MIN_DWELL_SECONDS to start. Once it plays it runs to its END
    // (onEnded below moves on — owner 2026-10-16); this timer is then only the stall safety net.
    const isVideo = current?.mediaType === "video";
    const wait = (waitingForPlay ? VIDEO_MIN_DWELL_SECONDS : isVideo ? Math.max(dwell, VIDEO_STALL_SECONDS) : dwell) * 1000;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const arm = () => {
      if (timer || document.visibilityState !== "visible") return;
      timer = setTimeout(() => {
        timer = null;
        setIndex((i) => (i + 1) % count);
      }, wait);
    };
    const onVis = () => {
      if (document.visibilityState === "visible") {
        // back in the app: the next ad now (the effect re-arms the timer for it)
        setIndex((i) => (i + 1) % count);
      } else if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
    arm();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- current changes exactly when index/count do
  }, [index, count, dwell, waitingForPlay, inView, onScreen]);

  // Warm the NEXT creative while this one shows: an image's file, or a video's opening bytes (2026-12-02: a rotation never lands
  // on a cold video). Only while near the screen; let go when this one changes.
  useEffect(() => {
    if (count <= 1 || !inView) return;
    const next = live[(index + 1) % count];
    if (!next) return;
    if (next.mediaType === "image" || next.mediaType === "slides") {
      const img = new Image();
      img.decoding = "async";
      img.src = next.media;
      return;
    }
    if (next.mediaType !== "video" || typeof document === "undefined") return;
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "auto";
    v.src = next.media;
    return () => {
      v.removeAttribute("src");
      v.load();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, count, inView]);

  if (!current) return null;

  const label = (
    <span
      className={cn(
        "pointer-events-none absolute z-10 rounded-full bg-black/55 font-semibold uppercase tracking-[0.06em] text-white",
        variant === "strip" ? "left-1 top-1/2 -translate-y-1/2 px-1.5 py-px text-[9px]" : variant === "tile" ? "left-1.5 top-1.5 px-2 py-0.5 text-[10px]" : "left-2 top-2 px-2 py-0.5 text-[10px]",
      )}
    >
      Ad
    </span>
  );

  // The tile's caption sits where a download's title does, over the same scrim.
  const caption =
    variant === "tile" ? (
      <span className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/80 via-black/25 to-transparent px-2 pb-1.5 pt-10">
        <span className="flex min-w-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-white/70">
          <span className="shrink-0 rounded-[3px] bg-white/90 px-1 text-[8.5px] font-extrabold text-black">Ad</span>
          <span className="truncate">Sponsored · {current.sponsor}</span>
        </span>
        {current.headline ? <span className="line-clamp-1 text-left text-[11px] font-medium text-white/95">{current.headline}</span> : null}
      </span>
    ) : null;

  const creative = (opts: { className: string; backdrop?: boolean }) =>
    !inView ? (
      <span aria-hidden className={cn(opts.className, "flex items-end bg-gradient-to-br from-slate-200 to-slate-300 p-2 dark:from-slate-800 dark:to-slate-900")}>
        <span className="truncate text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-500">{current.sponsor}</span>
      </span>
    ) : (
    <SelfAdCreative
      key={current.cr}
      ad={current}
      placement={placement}
      page={page}
      // 0208: every variant shows the creative whole (contain) — except the top strip, a 33 px bar the creative FILLS (2026-10-22)
      fit={variant === "strip" || feedFrame ? "cover" : "contain"}
      eager={variant === "strip"}
      backdrop={opts.backdrop}
      className={opts.className}
      onView={(v) => {
        viewRef.current = v;
      }}
      onPlaying={() => setPlayingCr(current.cr)}
      // with more than one ad, a video plays ONCE to its end and the next ad follows (owner 2026-10-16);
      // a lone ad keeps looping
      loop={count <= 1}
      onEnded={count > 1 && dwell ? () => setIndex((i) => (i + 1) % count) : undefined}
      onFail={() => bump((n) => n + 1)}
    />
  );

  /*
    🔴 The CARD takes the creative's own shape (owner, 2026-10-10, with a
    screenshot of a TV ad squeezed into a fixed 320 × 200 box beside two blurred
    bars, and of the advertiser preview as the reference): the media at its own
    ratio inside 320 × 500 (cardMediaBox), nothing cropped, then the same row
    the preview shows — Sponsored · sponsor, headline, description, Visit.
    The box is sized from the creative's stored w × h before the bytes arrive,
    so the media loading moves nothing; a rotation to a different shape does
    resize it, which is what "not a fixed size" asks for.
  */
  if (variant === "card") {
    /*
      A VIDEO in the download-result card is the result slot's own 320 × 200, like the image
      creatives there (owner 2026-10-12: "shorten the height and width of video ad so it fits
      in the download result card like 320 200"). Still never cropped: shown whole, over a
      soft blur of its own poster where the shapes differ (FIT_RULE).
    */
    const fixedVideo = current.mediaType === "video" && placement === "download_result_banner";
    // the landing and download pages' wide card (2026-11-27): the same ratio rule inside 600 × 600, shrunk to the column
    const box = fixedVideo ? RESULT_VIDEO_BOX : cardMediaBox(current.w, current.h, wide ? CARD_WIDE_MAX : undefined);
    const frame = feedFrame ? feedFrameStyle(current.w && current.h ? current.w / current.h : null) : null;
    return (
      <a
        ref={hostRef}
        href={current.url}
        target="_blank"
        rel="sponsored noopener noreferrer"
        onClick={(e) => {
        e.preventDefault();
        visitAd(current, viewRef.current);
      }}
        aria-label={`Ad from ${current.sponsor}${current.headline ? `: ${current.headline}` : ""} (opens the advertiser's site)`}
        style={frame ? undefined : { width: box.width }}
        className={cn(
          frame
            ? "block w-full touch-manipulation select-none overflow-hidden bg-card outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500"
            : "mx-auto block max-w-full touch-manipulation select-none overflow-hidden rounded-[1.25rem] bg-card ring-1 ring-inset ring-black/[0.06] outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:ring-white/10",
          className,
        )}
      >
        <span className="relative block w-full bg-muted" style={frame ?? { aspectRatio: `${box.width} / ${box.height}` }}>
          {/* 🔴 no "Ad" tag over the media (owner, 2026-10-14: "the ad label is covering the sponsored
              name") — it covered whatever the creative has in that corner, often the brand itself.
              The tag sits in the row below instead, where it covers nothing. */}
          {creative({ className: "h-full w-full animate-in fade-in duration-300 motion-reduce:animate-none", backdrop: fixedVideo })}
        </span>
        <span className="flex items-center gap-3 px-3.5 py-2.5 text-left">
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-muted-foreground">
              <span className="shrink-0 rounded-[4px] bg-foreground px-1 py-px text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-background">Ad</span>
              <span className="truncate">Sponsored · {current.sponsor}</span>
            </span>
            {current.headline ? <span className="line-clamp-2 text-[14px] font-bold leading-tight text-foreground">{current.headline}</span> : null}
            {current.body ? <span className="line-clamp-1 text-[12px] text-muted-foreground">{current.body}</span> : null}
          </span>
          <span className="shrink-0 rounded-full bg-foreground px-3.5 py-1.5 text-[12.5px] font-semibold text-background">Visit</span>
        </span>
      </a>
    );
  }

  return (
    <a
      ref={hostRef}
      href={current.url}
      target="_blank"
      rel="sponsored noopener noreferrer"
      // 2026-10-15 (owner): a tap anywhere on the ad opens its link at once — no details sheet, no warning (visitAd)
      onClick={(e) => {
        e.preventDefault();
        visitAd(current, viewRef.current);
      }}
      aria-label={`Ad from ${current.sponsor}${current.headline ? `: ${current.headline}` : ""} (opens the advertiser's site)`}
      // 2026-10-23 (owner): the top strip is Adsterra's 320 × 50 shape (topStripStyle), full width, at most 90 px, filled, square
      style={variant === "strip" ? topStripStyle() : undefined}
      className={cn(
        "relative block touch-manipulation select-none overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
        variant === "strip"
          ? "w-full"
          : "aspect-square w-full rounded-2xl bg-black/40",
        className,
      )}
    >
      {variant === "strip" ? label : null}
      {caption}
      {creative({ className: "h-full w-full animate-in fade-in duration-300 motion-reduce:animate-none", backdrop: variant === "strip" ? false : undefined })}
    </a>
  );
}
