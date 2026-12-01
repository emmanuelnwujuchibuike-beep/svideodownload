"use client";

import { Check, Copy, Share2, X } from "lucide-react";
import { useState, type CSSProperties } from "react";

import { haptic } from "@/lib/motion/haptics";
import { profilePath } from "@/lib/social/profile-url";

/**
 * "Get paid for your content" — on the owner's own profile, between the hero and
 * the posts tray (owner, 2026-10-11), so a creator sees it the moment they sign in
 * instead of having to find the lock tab.
 *
 *   · Before setup: what SUB is, and one button into the four-step setup.
 *   · Once live: "Your Content. Your Earnings." with Share Profile & Get Paid, the
 *     link itself (/u/<handle>?tab=sub) and Copy.
 *   · Closable: the X hides it for good on every device (0231); everything stays
 *     under the lock tab, which the card points to.
 * Owner-only: a visitor's profile never renders it.
 */
/** The card finish from design/frenzsave-earn-card.html: two soft light pools over a blue-to-violet sweep. */
const EARN_CARD_STYLE: CSSProperties = {
  background:
    "radial-gradient(120% 90% at 0% 0%, rgba(120,150,255,.55), rgba(120,150,255,0) 55%), radial-gradient(110% 90% at 100% 100%, rgba(40,18,120,.55), rgba(40,18,120,0) 60%), linear-gradient(140deg, rgb(59,91,240) 0%, rgb(75,69,230) 45%, rgb(91,52,214) 100%)",
  boxShadow: "inset 0 1px 0 rgba(255,255,255,.22), inset 0 0 0 1px rgba(255,255,255,.08), 0 24px 48px -20px rgba(70,50,220,.6)",
};

/** The padlock drawn exactly as in the design (its own shape, not the icon library one). */
function DesignLock({ className, strokeWidth }: { className: string; strokeWidth: number }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="4.5" y="10.5" width="15" height="10" rx="3" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

export function SubPromoCard({ handle, live, onOpen, onClose }: { handle: string; live: boolean; onOpen: () => void; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const url = () => `${window.location.origin}${profilePath(handle)}?tab=sub`;
  const copy = async () => {
    haptic("selection");
    try {
      await navigator.clipboard.writeText(url());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard refused */
    }
  };
  const share = async () => {
    haptic("selection");
    try {
      if (navigator.share) return void (await navigator.share({ title: "Subscribe to my content on Frenz", url: url() }));
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
    }
    await copy();
  };
  return (
    <section aria-label={live ? "Your subscription link" : "Get paid for your content"} style={EARN_CARD_STYLE} className="relative isolate mb-5 overflow-hidden rounded-[30px] px-6 pb-[22px] pt-6 text-white">
      {/*
        Owner 2026-12-01 (design/frenzsave-earn-card.html): NO wallpaper photo any more. The same layout on an upgraded
        gradient, a soft light bloom top-right and a quiet payout mark (a wallet with an arrow out), no text, no amounts.
        Pure CSS and one inline SVG: nothing to download.
      */}
      <div aria-hidden className="pointer-events-none absolute -right-[60px] -top-[70px] -z-10 h-[260px] w-[260px] rounded-full bg-[radial-gradient(circle,rgba(255,255,255,.18),rgba(255,255,255,0)_65%)]" />
      <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.1} strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute -right-[26px] bottom-[62px] -z-10 h-[190px] w-[190px] text-white opacity-[.12]">
        <rect x="2.5" y="6.5" width="17" height="12" rx="3" />
        <path d="M2.5 10h17" />
        <path d="M15 14.5h1.5" />
        <path d="M18.5 3.5h3v3" />
        <path d="M21.5 3.5 16.5 8.5" />
      </svg>
      <div className="relative flex items-center justify-between gap-2.5">
        <span aria-hidden className="flex h-14 w-14 items-center justify-center rounded-[18px] bg-white/[.14] ring-1 ring-inset ring-white/25 backdrop-blur">
          <DesignLock className="h-[26px] w-[26px]" strokeWidth={2} />
        </span>
        <span className="flex items-center gap-2.5">
          {!live ? <span className="flex h-[30px] items-center rounded-full bg-white px-[13px] text-[12.5px] font-extrabold leading-[normal] uppercase tracking-[.8px] text-[rgb(75,63,224)]">New</span> : null}
          <button
            type="button"
            aria-label="Close"
            onClick={() => {
              haptic("selection");
              onClose();
            }}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/[.12] ring-1 ring-inset ring-white/30 transition active:scale-90"
          >
            <X className="h-[15px] w-[15px]" strokeWidth={2.4} aria-hidden />
          </button>
        </span>
      </div>
      {live ? (
        <>
          <h2 className="relative mt-[26px] text-[30px] font-extrabold leading-[1.08] tracking-[-0.8px]">Your Content. Your Earnings.</h2>
          <p className="relative mt-2.5 text-[16px] leading-[1.5] text-white/[.86]">Share your profile so people can subscribe to your PRIVATE POSTS.</p>
          <button type="button" onClick={() => void share()} className="relative mt-5 flex h-[58px] w-full items-center justify-center gap-2.5 rounded-full bg-white text-[18px] font-extrabold text-[rgb(75,63,224)] shadow-[0_10px_24px_-12px_rgba(20,10,80,.55)] transition active:scale-[0.97]">
            <Share2 className="h-[18px] w-[18px]" aria-hidden /> Share Profile &amp; Get Paid
          </button>
          <div className="relative mt-2.5 flex items-center gap-2 rounded-2xl bg-white/12 py-1.5 pl-3.5 pr-1.5 ring-1 ring-inset ring-white/20">
            <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-white/90">frenzsave.com{profilePath(handle)}?tab=sub</span>
            <button type="button" onClick={() => void copy()} className="inline-flex min-h-[2.25rem] shrink-0 items-center gap-1.5 rounded-full bg-white/15 px-3 text-[12.5px] font-semibold transition active:scale-95">
              {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />} {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </>
      ) : (
        <>
          <h2 className="relative mt-[26px] text-[30px] font-extrabold leading-[1.08] tracking-[-0.8px]">Get paid for your content</h2>
          <p className="relative mt-2.5 text-[16px] leading-[1.5] text-white/[.86]">Set a monthly price, post subscriber-only photos and videos, and withdraw your earnings through Paystack or Flutterwave.</p>
          <button type="button" onClick={onOpen} className="relative mt-5 flex h-[58px] w-full items-center justify-center gap-2.5 rounded-full bg-white text-[18px] font-extrabold text-[rgb(75,63,224)] shadow-[0_10px_24px_-12px_rgba(20,10,80,.55)] transition active:scale-[0.97]">
            Set up in 4 steps
            <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
              <path d="M5 12h14m-6-6 6 6-6 6" />
            </svg>
          </button>
        </>
      )}
      <button type="button" onClick={onOpen} className="relative mt-3.5 flex items-center gap-2 text-[14px] font-semibold leading-[normal] text-white/[.82]">
        <DesignLock className="h-4 w-4 flex-none" strokeWidth={2.2} /> Always here under the lock tab below
      </button>
    </section>
  );
}
