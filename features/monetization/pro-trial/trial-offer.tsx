"use client";

import { Loader2 } from "lucide-react";
import dynamic from "next/dynamic";
import { cloneElement, useState, type ReactElement } from "react";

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
 * "Start free trial" — a SMALL button beside Go Pro / Upgrade to Pro on every Pro card and daily-limit card (owner,
 * 2026-11-30). Drawn only when this member's payment route offers the trial (the engine's offer). A tap opens the
 * application page, where the trial terms, the fee and the price after the trial are all shown before the card step.
 */
export function ProTrialButton({ offer }: { offer: ProTrialOffer }) {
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
        className="flex w-[6.75rem] shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl border border-frenz-violet/30 bg-frenz-violet/[0.07] px-2 py-1.5 text-center text-[12.5px] font-bold leading-tight text-frenz-violet transition active:scale-[0.97]"
      >
        <span aria-hidden className="text-[15px] leading-none">🎁</span>
        Start free trial
      </button>
      {open ? <ProTrialSheetLazy offer={offer} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/**
 * The main upgrade button with "Start free trial" BESIDE it (owner, 2026-11-30) — the row the upgrade button wraps its
 * main button in once an offer arrives. Lives here, in the trial's own chunk, so the pages the upgrade button sits on
 * carry only its loader (Phase 3). The caller's outer margins move to the row so the two stay level; the main button
 * takes the rest of the width.
 */
export function ProTrialRow({ offer, children }: { offer: ProTrialOffer; children: ReactElement<{ className?: string }> }) {
  const classes = (children.props.className ?? "").split(/\s+/).filter(Boolean);
  const outer = classes.filter((c) => /^-?m[tby]?-/.test(c));
  const main = cloneElement(children, { className: cn(classes.filter((c) => !outer.includes(c)).join(" "), "min-w-0 flex-1") });
  return (
    <div className={cn("flex gap-2", outer.join(" "))}>
      {main}
      <ProTrialButton offer={offer} />
    </div>
  );
}
