"use client";

import Link from "next/link";
import { AudioLines, Clapperboard, ImagePlay, Type, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Portal } from "@/components/ui/portal";
import { LinkPendingStripe } from "@/features/navigation/link-pending-stripe";
import { KLING_VIDEO_MODELS } from "@/lib/ai/kling/features/capabilities";

/**
 * The Frenz AI popup (owner, 2026-12-05): "a light pop up that shows about frenz Ai with a Frenz ai button to try and
 * also a maybe later. It should have a very convincing and easy understandable UI, that feels like a native app and
 * don't look like another ad. It should show model Kling 4.0 available".
 *
 * A native sheet: white (the dark card in dark mode — on bg-white the theme-following text went invisible,
 * owner screenshot 2026-12-10), rounded, rising from the bottom on a phone and centred on a wide screen, with what Frenz AI
 * does in three plain rows and two buttons. No gradient, no countdown, no flashing — nothing an ad would do.
 * When and how often it opens is lib/ai/promo.ts; this file is a dynamic import, fetched only when it shows.
 *
 * "Kling 4.0 available" is the NEWEST model the tools really run (KLING_VIDEO_MODELS[0]) — when Kling releases
 * the next one and it joins that list, this line follows by itself.
 */
const NEWEST = KLING_VIDEO_MODELS[0];

const ROWS = [
  { icon: Type, title: "Text to video", line: "Describe a scene and watch it play." },
  { icon: ImagePlay, title: "Photo to video", line: "Bring any picture to life." },
  { icon: AudioLines, title: "Voices and lip sync", line: "Natural voiceovers, faces that talk." },
] as const;

export function FrenzAiPromo({ onClose }: { onClose: () => void }) {
  // in on the next frame (a CSS transition — no animation library on the landing), out before unmounting
  const [shown, setShown] = useState(false);
  const tryRef = useRef<HTMLAnchorElement | null>(null);

  const close = () => {
    setShown(false);
    window.setTimeout(onClose, 220);
  };

  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true));
    tryRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const previous = document.body.style.overflowY;
    document.body.style.overflowY = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflowY = previous;
      window.removeEventListener("keydown", onKey);
    };
    // close is stable enough for a one-time listener; re-binding it would re-run the entrance
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Portalled: a `fixed` overlay is clipped by any blurred/transformed ancestor (components/ui/portal.tsx). */
  return (
    <Portal>
      <div className="fixed inset-0 z-[120] flex items-end justify-center sm:items-center sm:p-4">
        <button
          type="button"
          aria-label="Maybe later"
          onClick={close}
          className={`absolute inset-0 bg-black/30 transition-opacity duration-200 motion-reduce:transition-none ${shown ? "opacity-100" : "opacity-0"}`}
        />
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="frenz-ai-promo-title"
          aria-describedby="frenz-ai-promo-body"
          className={`frenz-ui relative w-full max-w-[420px] rounded-t-[28px] bg-frenz-card px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 text-frenz-ink shadow-frenz-float transition duration-200 ease-out motion-reduce:transition-none sm:rounded-[28px] sm:pb-5 ${
            shown ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
          }`}
        >
          {/* the grabber a native sheet has (phones) */}
          <span aria-hidden className="mx-auto mb-3 block h-[5px] w-9 rounded-full bg-frenz-line sm:hidden" />
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full text-frenz-muted transition-colors hover:bg-frenz-fill"
          >
            <X className="h-[18px] w-[18px]" aria-hidden />
          </button>

          <div className="flex items-center gap-3 pr-10">
            <span aria-hidden className="frenz-icon-glass flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] text-frenz-violet">
              <Clapperboard className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <p className="m-0 text-[13px] font-semibold text-frenz-muted">Frenz AI</p>
              {/* the newest model the tools really run (lib/ai/kling/features/capabilities.ts) */}
              <p className="m-0 mt-0.5 inline-flex items-center gap-1.5 rounded-full bg-frenz-fill px-2.5 py-0.5 text-[12.5px] font-semibold text-frenz-ink">
                <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {NEWEST.label} available
              </p>
            </div>
          </div>

          <h2 id="frenz-ai-promo-title" className="m-0 mt-4 font-heading text-[24px] font-bold leading-[1.15] tracking-[-0.5px]">
            Make a video from a sentence
          </h2>
          <p id="frenz-ai-promo-body" className="m-0 mt-1.5 text-[15px] leading-snug text-frenz-muted">
            Type an idea or add a photo, and Frenz AI turns it into a short video, right here in Frenz.
          </p>

          <ul className="m-0 mt-4 list-none divide-y divide-frenz-line overflow-hidden rounded-[18px] border border-frenz-line p-0">
            {ROWS.map((r) => (
              <li key={r.title} className="flex items-center gap-3 px-3.5 py-2.5">
                <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-frenz-violet/10 text-frenz-violet">
                  <r.icon className="h-[17px] w-[17px]" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[14.5px] font-semibold">{r.title}</span>
                  <span className="block text-[13px] leading-snug text-frenz-muted">{r.line}</span>
                </span>
              </li>
            ))}
          </ul>

          <Link
            ref={tryRef}
            href="/ai"
            onClick={onClose}
            className="relative mt-5 flex min-h-[50px] w-full items-center justify-center rounded-full bg-frenz-ink text-[16px] font-semibold text-frenz-card no-underline active:scale-[0.99]"
          >
            Try Frenz AI
            <LinkPendingStripe />
          </Link>
          <button type="button" onClick={close} className="mt-1.5 flex min-h-[44px] w-full items-center justify-center rounded-full text-[15px] font-semibold text-frenz-muted active:bg-frenz-fill">
            Maybe later
          </button>
        </div>
      </div>
    </Portal>
  );
}
