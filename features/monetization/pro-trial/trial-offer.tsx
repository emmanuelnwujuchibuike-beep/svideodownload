"use client";

import { Gift, Loader2 } from "lucide-react";
import dynamic from "next/dynamic";
import { cloneElement, useEffect, useState, type ReactElement, type ReactNode } from "react";

import { Portal } from "@/components/ui/portal";
import { hasAuthCookie } from "@/lib/auth/has-auth-cookie";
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
/** Where a guest goes: sign up, then back to Pricing with the trial sheet open (TRIAL_RETURN_PARAM). */
export const TRIAL_RETURN_PARAM = "trial";
const GUEST_TRIAL_URL = `/login?signup=1&next=${encodeURIComponent(`/pricing?${TRIAL_RETURN_PARAM}=1`)}`;

export function ProTrialTrigger({ offer, className, children, autoOpen = false }: { offer: ProTrialOffer; className?: string; children: ReactNode; autoOpen?: boolean }) {
  const [open, setOpen] = useState(false);
  /*
    Back from sign-up on /pricing?trial=1: the member asked for the trial before signing in, so the trial sheet opens by
    itself — once (the param is removed). Only for a signed-in member (the start route needs an account).
  */
  useEffect(() => {
    if (!autoOpen || !hasAuthCookie()) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get(TRIAL_RETURN_PARAM) !== "1") return;
    url.searchParams.delete(TRIAL_RETURN_PARAM);
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    setOpen(true);
  }, [autoOpen]);
  return (
    <>
      <button
        type="button"
        onPointerDown={() => void loadSheet()}
        onPointerEnter={() => void loadSheet()}
        onFocus={() => void loadSheet()}
        onClick={() => {
          // a guest signs up first — the trial needs an account (one per account, card checked against it)
          if (!hasAuthCookie()) return void window.location.assign(GUEST_TRIAL_URL);
          setOpen(true);
        }}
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
 * The Pro button and "Start free trial", IDENTICAL and STACKED (owner 2026-12-01): the trial button takes the Pro
 * button's own classes — colour, height, radius, text size, shadow — and each is full width, one above the other. Side by
 * side squeezed the Go Pro card's price and countdown off its edge on a phone; stacked, nothing is ever cut, on any
 * screen. The trial's icon and words always sit on ONE centred line. The caller's outer margins move to the stack.
 */
export function ProTrialRow({ offer, children }: { offer: ProTrialOffer; children: ReactElement<{ className?: string }> }) {
  const classes = (children.props.className ?? "").split(/\s+/).filter(Boolean);
  const outer = classes.filter((c) => /^-?m[tby]?-/.test(c));
  const shared = classes.filter((c) => !outer.includes(c) && !/^(w-|min-w-|max-w-|basis-|grow|shrink|flex-(1|auto|none|initial)$)/.test(c));
  const main = cloneElement(children, { className: cn(shared.join(" "), "w-full") });
  return (
    <div className={cn("grid gap-2", outer.join(" "))}>
      {main}
      {/* the Pro button's look, then forced to one centred line (it may be a two-line card: price over countdown) */}
      <ProTrialTrigger
        offer={offer}
        autoOpen
        className={cn(shared.join(" "), "w-full", "flex flex-row flex-nowrap items-center justify-center gap-2 whitespace-nowrap text-center")}
      >
        <ProTrialLabel />
      </ProTrialTrigger>
    </div>
  );
}
