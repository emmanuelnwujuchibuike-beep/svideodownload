import { ArrowRight, Check, Download, Images, Lock, Share2 } from "lucide-react";
import type { CSSProperties } from "react";

import { BLUR_CLIP_WIDTH_FOR, BLUR_LEVEL_HINT, BLUR_LEVEL_LABEL, BLUR_STILL_WIDTH_FOR, type BlurBand } from "@/lib/sub/blur-level";
import { cn } from "@/lib/utils";

/*
  How Frenz Exclusive LOOKS, drawn for exclusive.frenzsave.com (owner, 2026-12-05: "how exclusive feed is shown, and how
  is blurred and how the design is").

  🔴 NO MEMBER'S POST. The picture is a Frenzsave brand illustration (public/ai/styles/realistic.webp) and the creator is
  "Your name": every frame here is labelled an illustration. The previews are made the way the product makes them — the
  same tiny stored stills (public/exclusive-site/sample-20.webp and -32.webp, 20 and 32 px wide, the widths
  lib/sub/blur-level.ts stores) stretched under the same CSS blur, a share of the frame's width (app/globals.css
  .sub-blur-*). So what a visitor sees here is what a non-subscriber sees in the app.

  The locked card is features/sub/exclusive-feed.tsx LockedPreviewCard, as static markup: the same layout, words and
  colours. No script.
*/

const SHARP = "/exclusive-site/sample.webp";
const STILL: Record<BlurBand, string> = { light: "/exclusive-site/sample-32.webp", medium: "/exclusive-site/sample-20.webp", strong: "/exclusive-site/sample-20.webp" };
/** The CSS blur of each band, as app/globals.css draws it: px for a browser without container units, then cqw. */
const BLUR_CQW: Record<BlurBand, number> = { light: 1.25, medium: 3.1, strong: 5.8 };

/** One stored preview under its band's blur — the frame is the container its blur is measured against. */
export function BlurredSample({ band, className }: { band: BlurBand; className?: string }) {
  return (
    <span aria-hidden className={cn("absolute inset-0 overflow-hidden", className)} style={{ containerType: "inline-size" } as CSSProperties}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={STILL[band]} alt="" width={BLUR_STILL_WIDTH_FOR[band]} height={BLUR_STILL_WIDTH_FOR[band]} decoding="async" className="h-full w-full scale-110 object-cover" style={{ filter: `blur(${BLUR_CQW[band]}cqw)` }} />
    </span>
  );
}

/** The illustration's creator: an initial in the brand ring, never a member's face. */
function Avatar() {
  return (
    <span className="shrink-0 rounded-full bg-[linear-gradient(135deg,#5B5BF0,#7B5CF0,#C06BF0)] p-[2px]">
      <span className="flex h-[38px] w-[38px] items-center justify-center rounded-full border-2 border-white bg-[#EEEAFE] text-[15px] font-bold text-[#5B3FD9]">Y</span>
    </span>
  );
}

const CHIP = "inline-flex h-[30px] items-center gap-1.5 rounded-full border border-white/35 bg-white/20 px-[11px] text-[12.5px] font-semibold text-white";

/** A locked post in the exclusive feed, as someone who has not subscribed sees it. */
export function LockedCard({ price, periodDays, posts }: { price: string; periodDays: number; posts: number }) {
  return (
    <figure className="m-0 overflow-hidden rounded-[22px] border border-frenz-line bg-white text-[#0E0E12] shadow-[0_18px_40px_-24px_rgba(14,14,18,0.35)]">
      <div className="flex items-center gap-3 px-4 pb-2.5 pt-3">
        <Avatar />
        <div className="min-w-0 flex-1">
          <p className="m-0 flex items-center gap-1.5 text-[16.5px] font-bold tracking-[-0.01em]">
            Your name <span className="text-[14px] font-medium text-[#8A8A96]">· 2h</span>
          </p>
          <p className="m-0 mt-0.5 text-[13.5px] font-semibold text-[#7B5CF0]">View profile</p>
        </div>
      </div>
      <div className="relative isolate aspect-square w-full overflow-hidden bg-[#1A1430]">
        <BlurredSample band="medium" />
        <span aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,rgba(14,14,18,.08),rgba(14,14,18,0)_35%,rgba(14,14,18,.5))]" />
        <span className="absolute inset-x-3.5 top-3.5 flex justify-between gap-2">
          <span className={CHIP}>
            <Images className="h-[13px] w-[13px]" aria-hidden />
            Photo
          </span>
          <span className={CHIP}>1 / {posts}</span>
        </span>
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-3.5 p-6 text-center text-white">
          <span aria-hidden className="flex h-[66px] w-[66px] items-center justify-center rounded-full border border-white/45 bg-white/20 shadow-[0_10px_30px_-10px_rgba(0,0,0,0.35)]">
            <Lock className="h-[26px] w-[26px]" strokeWidth={2.2} />
          </span>
          <span className="text-[21px] font-extrabold tracking-[-0.02em]">Subscribers only</span>
          <span className="-mt-2 text-[14px] opacity-90">Subscribe to unlock all {posts} posts</span>
        </span>
      </div>
      <div className="flex items-center gap-3 px-4 pb-1.5 pt-4">
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[23px] font-extrabold tracking-[-0.03em] tabular-nums">
            {price} <small className="text-[14px] font-semibold tracking-normal text-[#8A8A96]">/ {periodDays} days</small>
          </p>
          <p className="m-0 mt-0.5 text-[12.5px] text-[#8A8A96]">Doesn&apos;t renew automatically</p>
        </div>
        <span className="flex h-[48px] shrink-0 items-center gap-2 rounded-full bg-[#0E0E12] px-[22px] text-[15.5px] font-bold text-white shadow-[0_10px_24px_-10px_rgba(14,14,18,0.45)]">
          Subscribe
          <ArrowRight className="h-4 w-4" strokeWidth={2.6} aria-hidden />
        </span>
      </div>
      <div className="flex flex-wrap gap-2 px-4 pb-[18px] pt-2.5">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F4F3F8] px-[11px] py-[7px] text-[12.5px] font-semibold text-[#4A4A55]">
          <Check className="h-3.5 w-3.5 text-[#7B5CF0]" strokeWidth={2.6} aria-hidden />
          All exclusive posts
        </span>
      </div>
      <figcaption className="border-t border-frenz-line px-4 py-2.5 text-[12px] text-muted-foreground">Illustration: a locked post, as someone who has not subscribed sees it.</figcaption>
    </figure>
  );
}

/** The same post, opened by a subscriber: the full picture, their own @handle over it, and no way to share or save it. */
export function UnlockedCard() {
  return (
    <figure className="m-0 overflow-hidden rounded-[22px] border border-frenz-line bg-white text-[#0E0E12] shadow-[0_18px_40px_-24px_rgba(14,14,18,0.35)]">
      <div className="flex items-center gap-3 px-4 pb-2.5 pt-3">
        <Avatar />
        <div className="min-w-0 flex-1">
          <p className="m-0 flex items-center gap-1.5 text-[16.5px] font-bold tracking-[-0.01em]">
            Your name <span className="text-[14px] font-medium text-[#8A8A96]">· 2h</span>
          </p>
          <p className="m-0 mt-0.5 text-[13.5px] font-semibold text-[#7B5CF0]">View profile</p>
        </div>
      </div>
      <div className="relative aspect-square w-full overflow-hidden bg-[#1A1430]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={SHARP} alt="Illustration: a city skyline at sunset behind palm trees" width={152} height={152} decoding="async" loading="lazy" className="h-full w-full object-cover" />
        {/* the viewer's own @handle, lightly over the picture (the app draws it on every subscriber post) */}
        <span aria-hidden className="absolute inset-0 flex rotate-[-18deg] items-center justify-center text-[22px] font-bold tracking-wide text-white/25">
          @subscriber
        </span>
      </div>
      <div className="flex items-center justify-between gap-3 px-4 py-3.5 text-[13px] text-[#4A4A55]">
        <span className="font-medium">Caption, only for subscribers</span>
        <span className="flex items-center gap-2 text-[#B5B5BF]" aria-label="Share and save are switched off">
          <Share2 className="h-4 w-4" aria-hidden />
          <Download className="h-4 w-4" aria-hidden />
        </span>
      </div>
      <figcaption className="border-t border-frenz-line px-4 py-2.5 text-[12px] text-muted-foreground">Illustration: the same post, opened by a subscriber.</figcaption>
    </figure>
  );
}

/** The creator's choice, side by side: what subscribers see, then each blur band a non-subscriber may get. */
export function BlurLevels() {
  const bands: BlurBand[] = ["light", "medium", "strong"];
  return (
    <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <li className="overflow-hidden rounded-[18px] border border-frenz-line">
        <div className="relative aspect-square bg-[#1A1430]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={SHARP} alt="Illustration: the full picture a subscriber sees" width={152} height={152} decoding="async" loading="lazy" className="h-full w-full object-cover" />
        </div>
        <div className="p-3">
          <p className="m-0 text-[14.5px] font-semibold">Subscribers</p>
          <p className="m-0 mt-1 text-[12.5px] leading-snug text-muted-foreground">The full photo or video, from private storage.</p>
        </div>
      </li>
      {bands.map((b) => (
        <li key={b} className="overflow-hidden rounded-[18px] border border-frenz-line">
          <div className="relative aspect-square overflow-hidden bg-[#1A1430]">
            <BlurredSample band={b} />
            <span aria-hidden className="absolute inset-0 flex items-center justify-center text-white">
              <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/45 bg-white/20">
                <Lock className="h-[18px] w-[18px]" strokeWidth={2.2} />
              </span>
            </span>
          </div>
          <div className="p-3">
            <p className="m-0 text-[14.5px] font-semibold">
              {BLUR_LEVEL_LABEL[b]}
              {b === "medium" ? <span className="ml-1.5 rounded-full bg-frenz-violet/10 px-2 py-0.5 text-[11px] font-semibold text-frenz-violet">Default</span> : null}
            </p>
            <p className="m-0 mt-1 text-[12.5px] leading-snug text-muted-foreground">{BLUR_LEVEL_HINT[b]}</p>
            <p className="m-0 mt-1.5 text-[11.5px] font-medium tabular-nums text-muted-foreground">
              Public preview: {BLUR_STILL_WIDTH_FOR[b]} px photo · {BLUR_CLIP_WIDTH_FOR[b]} px video
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The slider the creator drags when posting: left is Light, right is Strong (lib/sub/blur-level.ts bands). */
export function BlurSlider() {
  return (
    <div aria-hidden className="rounded-[18px] border border-frenz-line p-4">
      <div className="flex items-center justify-between text-[13px] font-semibold">
        <span>Blur</span>
        <span className="text-frenz-violet">Medium</span>
      </div>
      <div className="relative mt-3 h-2 rounded-full bg-frenz-fill">
        <span className="absolute inset-y-0 left-0 w-1/2 rounded-full bg-frenz-violet" />
        <span className="absolute left-1/2 top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-frenz-violet shadow" />
      </div>
      <div className="mt-2 flex justify-between text-[12px] text-muted-foreground">
        <span>Light</span>
        <span>Medium</span>
        <span>Strong</span>
      </div>
    </div>
  );
}
