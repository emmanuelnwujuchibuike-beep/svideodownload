"use client";

import { Gift, Loader2 } from "lucide-react";
import dynamic from "next/dynamic";
import { cloneElement, useState, type ReactElement, type ReactNode } from "react";

import { Portal } from "@/components/ui/portal";
import { trialLengthLabel, trialOfferSummary, type ProTrialOffer } from "@/lib/trial/pro-trial";
import { cn } from "@/lib/utils";

/**
 * The application page (the card-check sheet) loads only for a member who reaches for "Start free trial": the moment a
 * finger touches it (or a pointer hovers / it takes focus), well before the tap completes — so the sheet usually opens
 * with its code already here. The browser keeps the one module; a second call costs nothing.
 */
const loadSheet = () => import("./trial-sheet");
const ProTrialSheetLazy = dynamic(() => loadSheet().then((m) => m.ProTrialSheet), {
  ssr: false,
  // the tap answers at once: a white screen with a spinner while the sheet's code arrives (portaled: cards are transformed)
  loading: () => (
    <Portal>
      <div className="fixed inset-0 z-[150] flex items-center justify-center bg-white" aria-busy="true">
        <Loader2 className="h-6 w-6 animate-spin text-neutral-400" aria-label="Loading" />
      </div>
    </Portal>
  ),
});

/**
 * Anything that opens the trial sheet. The caller decides how it LOOKS (owner 2026-12-01: "the upgrade to pro and free
 * trial button must be the same in design, visibility and structure, no one should be more noticeable than the other"),
 * so each place draws it exactly like the Pro control beside it.
 */
export function ProTrialTrigger({ offer, className, children }: { offer: ProTrialOffer; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onPointerDown={() => void loadSheet()}
        onPointerEnter={() => void loadSheet()}
        onFocus={() => void loadSheet()}
        onClick={() => setOpen(true)}
        aria-label={`Start ${trialLengthLabel(offer.durationDays)}. ${trialOfferSummary(offer)}`}
        className={className}
      >
        {children}
      </button>
      {open ? <ProTrialSheetLazy offer={offer} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** The trial's own label: a gift ICON (never an emoji, the owner's first rule) and the words. */
export function ProTrialLabel() {
  return (
    <>
      <Gift className="h-[1.15em] w-[1.15em] shrink-0" strokeWidth={2.2} aria-hidden />
      <span className="truncate">Start free trial</span>
    </>
  );
}

/** Standalone (no Pro button to copy): a full-width button in the Pro gradient. */
export function ProTrialButton({ offer, className }: { offer: ProTrialOffer; className?: string }) {
  return (
    <ProTrialTrigger
      offer={offer}
      className={cn(
        "inline-flex min-h-[3rem] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-violet-600 px-4 text-[15px] font-bold text-white transition active:scale-[0.97]",
        className,
      )}
    >
      <ProTrialLabel />
    </ProTrialTrigger>
  );
}

/**
 * The Pro button and "Start free trial" side by side, IDENTICAL (owner 2026-12-01): the trial button takes the Pro
 * button's own classes — colour, height, radius, text size, shadow — and the two share the row equally. The caller's
 * outer margins move to the row so the two stay level.
 */
export function ProTrialRow({ offer, children }: { offer: ProTrialOffer; children: ReactElement<{ className?: string }> }) {
  const classes = (children.props.className ?? "").split(/\s+/).filter(Boolean);
  const outer = classes.filter((c) => /^-?m[tby]?-/.test(c));
  // width comes from the row (each half), never from the button; side padding a little tighter so both labels fit
  const shared = classes.filter((c) => !outer.includes(c) && !/^(w-|min-w-|max-w-|basis-|px-|pl-|pr-|grow|shrink|flex-(1|auto|none|initial)$)/.test(c));
  const equal = "min-w-0 flex-1 basis-0 px-3 whitespace-nowrap";
  const main = cloneElement(children, { className: cn(shared.join(" "), equal) });
  return (
    <div className={cn("flex gap-2", outer.join(" "))}>
      {main}
      {/* defaults first, then the Pro button's own classes, so its look always wins and the two are the same */}
      <ProTrialTrigger offer={offer} className={cn("inline-flex items-center justify-center gap-2", shared.join(" "), equal)}>
        <ProTrialLabel />
      </ProTrialTrigger>
    </div>
  );
}
