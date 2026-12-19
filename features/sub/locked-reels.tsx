"use client";

import { ArrowRight, Film, Images, Loader2, Lock, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { VerifiedTick } from "@/components/badges/identity-badges";
import { setClipLayer } from "@/features/sub/blurred-clip";
import { suspendPlayback } from "@/lib/media/video-coordinator";
import { BlurredSlides } from "@/features/sub/blurred-slides";
import type { Card, DiscoverCreator } from "@/features/sub/exclusive-feed";
import { lockedKindLabel, unlockLine } from "@/features/sub/exclusive-labels";
import { useSubscribeCheckout } from "@/features/sub/subscribe-checkout";
import { usd } from "@/lib/creator/membership/engine";
import { profilePath } from "@/lib/social/profile-url";

/** Pages either side of the one on screen that keep their media mounted — the rest are empty frames. */
const NEAR = 1;

/*
  A LOCKED POST, OPENED IN REELS (owner, 2026-11-01: "users should be able to click on blurred exclusive feed and it
  remains blurred in reels too and scrollable like normal reels but blurred for unsubscriber").

  Full screen, one locked post per page, swiped up and down like Reels with native scroll-snap. Every page is the SAME
  blurred preview the feed card shows (BlurredSlides: the server's tiny stills and clips, never a file), so opening it
  reveals nothing more — the lock, the creator and the real price stay on it, and Subscribe is the card's own checkout.

  Light by construction: only the page on screen and its neighbours mount their media (NEAR), BlurredClip plays only what
  is in view, and while this is open it owns the clips' decode slots (setClipLayer) — the feed's clips under it pause.
*/
export function LockedReels({ cards, creators, startId, onClose }: { cards: Card[]; creators: Record<string, DiscoverCreator>; startId: string; onClose: () => void }) {
  // a card whose creator the server did not send is not drawn in the feed either
  const list = cards.filter((c) => creators[c.creatorId]);
  const start = Math.max(0, list.findIndex((c) => c.id === startId));
  const [at, setAt] = useState(start);
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // opens on the tapped post; the clips' slots belong to this layer until it closes
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = start * el.clientHeight;
    setClipLayer(root.current);
    // a subscribed post's video in the feed underneath pauses too (it is not a blurred clip, so the layer alone misses it)
    const release = suspendPlayback();
    return () => {
      setClipLayer(null);
      release();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  }, []);

  // the page behind stays put; Escape closes
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return createPortal(
    <div ref={root} role="dialog" aria-modal="true" aria-label="Locked exclusive posts" className="fixed inset-0 z-[80] bg-black text-white">
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          const i = Math.round(el.scrollTop / Math.max(1, el.clientHeight));
          if (i !== at) setAt(i);
        }}
        className="absolute inset-x-0 bottom-[env(safe-area-inset-bottom)] top-[var(--frenz-safe-top,0px)] snap-y snap-mandatory overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {list.map((card, i) => (
          <LockedPage key={card.id} card={card} creator={creators[card.creatorId]!} near={Math.abs(i - at) <= NEAR} />
        ))}
      </div>
      <div className="pointer-events-none absolute inset-x-0 top-[var(--frenz-safe-top,0px)] z-[3] flex items-center justify-between bg-gradient-to-b from-black/50 to-transparent px-3 pb-6 pt-2">
        <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-white/85 [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">
          <Lock className="h-3.5 w-3.5" aria-hidden /> Subscribers only
        </span>
        <button type="button" aria-label="Close" onClick={onClose} className="pointer-events-auto inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/35 transition active:bg-white/10">
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>
    </div>,
    document.body,
  );
}

function LockedPage({ card, creator, near }: { card: Card; creator: DiscoverCreator; near: boolean }) {
  const { state, subscribe, sheet } = useSubscribeCheckout();
  const total = creator.totalPosts ?? null;
  const kind = lockedKindLabel(card);
  return (
    <section aria-label={`${creator.name}, locked ${kind.toLowerCase()}`} className="relative h-full w-full snap-start snap-always overflow-hidden bg-[#1A1430]">
      {sheet}
      {near ? <BlurredSlides slides={card.slides} cover={card.coverUrl} fallbackStill={card.blurUrl} fallbackClip={card.blurVideoUrl} level={card.blurLevel} /> : null}
      <span aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,.25),rgba(0,0,0,0)_25%,rgba(0,0,0,0)_55%,rgba(0,0,0,.7))]" />
      <span className="pointer-events-none absolute left-3 top-16 inline-flex h-[30px] items-center gap-1.5 rounded-full border border-white/35 bg-white/20 px-[11px] text-[12.5px] font-semibold">
        {card.hasVideo ? <Film className="h-[13px] w-[13px]" aria-hidden /> : <Images className="h-[13px] w-[13px]" aria-hidden />}
        {kind}
        {card.mature ? " · 18+" : ""}
      </span>
      <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3.5 p-6 text-center">
        <span aria-hidden className="flex h-[66px] w-[66px] items-center justify-center rounded-full border border-white/45 bg-white/20 shadow-[0_10px_30px_-10px_rgba(0,0,0,0.35)]">
          <Lock className="h-[26px] w-[26px]" strokeWidth={2.2} />
        </span>
        <span className="text-[21px] font-extrabold tracking-[-0.02em]">Subscribers only</span>
        <span className="-mt-2 text-[14px] opacity-90">{unlockLine(total)}</span>
      </span>
      {/* the creator, their real price and the card's own checkout, over the foot like a reel's caption */}
      <div className="absolute inset-x-0 bottom-0 px-4 pb-8">
        <div className="flex items-center gap-2.5">
          {creator.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- a profile photo at its own CDN size
            <img src={creator.avatarUrl} alt="" width={40} height={40} decoding="async" className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-white/70" />
          ) : (
            <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20 text-[16px] font-bold ring-2 ring-white/70">
              {creator.name.replace(/^@/, "").charAt(0).toUpperCase()}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="m-0 flex min-w-0 items-center gap-1 text-[15.5px] font-bold [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">
              <span className="truncate">{creator.name}</span>
              {creator.verified ? <VerifiedTick size="sm" className="h-4 w-4" /> : null}
            </p>
            <Link href={`${profilePath(creator.handle)}?tab=sub`} prefetch={false} className="inline-flex min-h-6 items-center text-[13px] font-semibold text-white/85 no-underline">
              View profile
            </Link>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[21px] font-extrabold tracking-[-0.03em] tabular-nums [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">
              {creator.inquiry ? "Price on inquiry" : <>{usd(creator.totalCents)} <small className="text-[13px] font-semibold tracking-normal text-white/75">/ {creator.periodDays} days</small></>}
            </p>
            <p className="m-0 mt-0.5 text-[12px] text-white/75">{creator.inquiry ? "Ask the creator about price and periods" : "Doesn\u2019t renew automatically"}</p>
          </div>
          {creator.inquiry ? (
            <Link href={`${profilePath(creator.handle)}?tab=sub`} prefetch={false} className="flex h-[52px] shrink-0 items-center rounded-full bg-white px-[26px] text-[16px] font-bold text-[#0E0E12] no-underline">
              Inquire
            </Link>
          ) : (
          <button
            type="button"
            onClick={() => subscribe(creator.id, creator.totalCents)}
            disabled={state === "busy"}
            className="flex h-[52px] shrink-0 items-center gap-2 rounded-full bg-white px-[26px] text-[16px] font-bold text-[#0E0E12] transition-transform duration-150 active:scale-[0.97] disabled:opacity-60"
          >
            {state === "busy" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            Subscribe
            <ArrowRight className="h-4 w-4" strokeWidth={2.6} aria-hidden />
          </button>
          )}
        </div>
        {typeof state === "object" ? (
          <p role="alert" className="mt-2 text-[12.5px] font-medium text-rose-300">
            {state.error}
          </p>
        ) : null}
      </div>
    </section>
  );
}
