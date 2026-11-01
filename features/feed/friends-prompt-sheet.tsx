"use client";

import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { PendingLink } from "@/features/frenz-ui/pending";
import { SearchIcon } from "@/features/frenz-ui/icons";
import { SuggestionDeck } from "@/features/friends/suggestion-deck";
import { haptic } from "@/lib/motion/haptics";
import { suspendPlayback } from "@/lib/media/video-coordinator";
import type { PersonSuggestion } from "@/lib/social/people/engine";

/** A pull this far down (px), or a flick this fast (px/ms), closes the sheet. */
const CLOSE_PULL = 110;
const CLOSE_FLICK = 0.6;
/** The sheet's slide in and out (ms). */
const SLIDE_MS = 260;

/*
  The Feed's full-screen "Add friends" (owner, 2026-11-01, from the Add friends page screenshot). The same title, line and
  Suggestions deck as /friends/discover (SuggestionDeck "hero": tap Add or Skip — the cards themselves stay tap-only, the
  owner's 2026-10-31 rule), full screen on the plain white ground. The SHEET is what swipes: pull it down to put it away,
  or ✕. Search hands over to the Add friends page, where finding someone yourself lives.
*/
export function FriendsPromptSheet({ people, onClose }: { people: PersonSuggestion[]; onClose: () => void }) {
  const sheet = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const closing = useRef(false);
  // the feed video under this opaque sheet pauses, and stays paused while it is open (post-viewer.tsx's rule)
  useLayoutEffect(() => suspendPlayback(), []);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    haptic("light");
    const el = sheet.current;
    if (el) {
      el.style.transition = `transform ${SLIDE_MS}ms cubic-bezier(.32,.72,0,1)`;
      el.style.transform = "translateY(100%)";
    }
    window.setTimeout(onClose, SLIDE_MS);
  };

  // slides up on the next frame; the page under it stays put while it is open; Escape closes
  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true));
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  }, []);

  // pull down to close — only from the top of the sheet's own scroll, so reading further down never closes it
  useEffect(() => {
    const el = sheet.current;
    if (!el) return;
    let y0 = 0;
    let t0 = 0;
    let dy = 0;
    let pulling = false;
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      pulling = !!t && e.touches.length === 1 && (scroller.current?.scrollTop ?? 0) <= 0;
      y0 = t?.clientY ?? 0;
      t0 = e.timeStamp;
      dy = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!pulling || closing.current) return;
      dy = (e.touches[0]?.clientY ?? y0) - y0;
      if (dy <= 0) {
        el.style.transform = "";
        return;
      }
      if (e.cancelable) e.preventDefault();
      el.style.transition = "none";
      el.style.transform = `translateY(${dy}px)`;
    };
    const onEnd = (e: TouchEvent) => {
      if (!pulling || closing.current) return;
      pulling = false;
      const speed = dy / Math.max(1, e.timeStamp - t0);
      if (dy > CLOSE_PULL || (dy > 24 && speed > CLOSE_FLICK)) return close();
      el.style.transition = `transform ${SLIDE_MS}ms cubic-bezier(.32,.72,0,1)`;
      el.style.transform = "";
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd, { passive: true });
    el.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the element is stable for the sheet's life
  }, []);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby="friends-prompt-title" className="fixed inset-0 z-[90]">
      <div
        ref={sheet}
        className="frenz-ui absolute inset-0 flex flex-col bg-white text-frenz-ink dark:bg-frenz-page"
        style={{ transform: shown ? "translateY(0)" : "translateY(100%)", transition: `transform ${SLIDE_MS}ms cubic-bezier(.32,.72,0,1)` }}
      >
        <div className="flex shrink-0 flex-col items-center pt-[max(0.5rem,var(--frenz-safe-top))]">
          <span aria-hidden className="h-1 w-10 rounded-full bg-frenz-ink/15" />
          <div className="flex w-full justify-end px-3">
            <button type="button" aria-label="Close" onClick={close} className="flex h-11 w-11 items-center justify-center rounded-full bg-frenz-ink/[0.06] transition active:scale-95">
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
        </div>
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          <header className="mb-4">
            <h1 id="friends-prompt-title" className="font-heading text-[34px] font-extrabold leading-[1.05] tracking-[-1.2px]">
              Add friends
            </h1>
            <p className="mt-1.5 text-[15px] leading-snug text-frenz-muted">Go through suggestions, or find someone yourself.</p>
          </header>
          <SuggestionDeck initial={people} variant="hero" />
          <PendingLink
            href="/friends/discover"
            prefetch={false}
            onClick={() => haptic("light")}
            className="mt-4 flex h-12 w-full items-center justify-center rounded-full bg-frenz-ink/[0.06] text-[15px] font-bold text-frenz-ink"
            inner="inline-flex items-center gap-2"
            spinnerSize={16}
          >
            <SearchIcon size={18} />
            Find someone yourself
          </PendingLink>
        </div>
      </div>
    </div>,
    document.body,
  );
}
