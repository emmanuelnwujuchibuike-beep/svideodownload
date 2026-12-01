"use client";

import { AlertCircle, CalendarClock, Crown, Loader2, Lock, ShieldCheck, X } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { Portal } from "@/components/ui/portal";
import {
  formatTrialDate,
  formatTrialMoney,
  intervalLabel,
  subscriptionPriceLabel,
  trialConsentText,
  trialEndDate,
  trialFeeAppliedLabel,
  trialFeeDescription,
  trialFeeTerms,
  trialLengthLabel,
  TRIAL_FEE_TITLE,
  type ProTrialOffer,
} from "@/lib/trial/pro-trial";
import { cn } from "@/lib/utils";

import { startProTrial } from "./trial-adapter";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  START THE PRO FREE TRIAL — the registration sheet (Phase 2, UI only)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Everything a member agrees to is on screen BEFORE the card step: the trial length, the ₦200 card-validity fee
 * (charged now, not refundable, not credited), what the existing Pro plan then charges, the exact first charge date
 * and the interval. The confirm button stays off until the consent is ticked.
 *
 * No card form here, ever: the card is entered on Paystack's own secure page (Phase 4, trial-adapter.ts), which also
 * runs any check the bank asks for. Until the engine exists the button answers "not open yet" and nothing is charged.
 */
export type TrialSheetState = "review" | "submitting" | "unavailable" | "failed";

export function ProTrialSheetBody({
  offer,
  now,
  state,
  error,
  consent,
  onConsent,
  onConfirm,
  onClose,
}: {
  offer: ProTrialOffer;
  /** when the sheet opened — the first charge date is worked out from it */
  now: number;
  state: TrialSheetState;
  error?: string | null;
  consent: boolean;
  onConsent: (v: boolean) => void;
  onConfirm: () => void;
  onClose?: () => void;
}) {
  const consentId = useId();
  const firstCharge = trialEndDate(now, offer.durationDays);
  const busy = state === "submitting";
  const days = offer.durationDays === 1 ? "1 day" : `${offer.durationDays} days`;

  return (
    <div className="relative mx-auto flex h-full w-full max-w-md flex-col text-neutral-950">
      {onClose ? (
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-4 top-2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-neutral-100 text-neutral-600 active:scale-95">
          <X className="h-5 w-5" />
        </button>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4">
        {/* the headline */}
        <div className="pt-3 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-[18px] bg-gradient-to-br from-frenz-blue to-frenz-violet text-white shadow-[0_12px_30px_-10px_hsl(var(--frenz-violet)/0.75)]">
            <Crown className="h-6 w-6" strokeWidth={2.2} />
          </span>
          <p className="mt-2 text-[11.5px] font-bold uppercase tracking-[0.22em] text-frenz-violet">Frenz {offer.planName}</p>
          <h2 id="pro-trial-title" className="mt-1 text-[24px] font-extrabold leading-[1.15] tracking-[-0.03em]">
            Start your <span className="whitespace-nowrap">{trialLengthLabel(offer.durationDays)}</span>
          </h2>
          <p className="mx-auto mt-1.5 max-w-[21rem] text-[14px] leading-snug text-neutral-500">
            Everything in {offer.planName} for {days}. Then {subscriptionPriceLabel(offer)} unless you cancel.
          </p>
        </div>

        {/* the subscription the member is agreeing to */}
        <section aria-labelledby="pro-trial-sub" className="mt-5 rounded-[22px] border border-neutral-200 p-4">
          <h3 id="pro-trial-sub" className="text-[12px] font-bold uppercase tracking-[0.14em] text-neutral-400">
            Your {offer.planName} subscription
          </h3>
          <dl className="mt-2 divide-y divide-neutral-100 text-[13.5px]">
            <Term label="Trial duration" value={days} />
            <Term label="First subscription charge" value={formatTrialMoney(offer.subscription)} strong />
            <Term label="First charge date" value={formatTrialDate(firstCharge)} />
            <Term label="Billing interval" value={intervalLabel(offer.interval)} />
            <Term label="Future renewals" value={`${subscriptionPriceLabel(offer)} on the ${offer.planName} plan, until you cancel`} />
          </dl>
          <p className="mt-2 flex items-start gap-1.5 text-[11.5px] leading-snug text-neutral-400">
            <CalendarClock className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
            Worked out from now. The exact date is set when your card is verified and shown on your Plan page.
          </p>
        </section>

        {/* the fee — its own card, never folded into the price; no amount here (owner 2026-11-30: it is on the label under the button) */}
        <section aria-labelledby="pro-trial-fee" className="mt-3 rounded-[22px] bg-neutral-950 p-4 text-white">
          <h3 id="pro-trial-fee" className="flex items-center gap-2 text-[14px] font-bold">
            <ShieldCheck className="h-4 w-4 shrink-0 text-frenz-violet" aria-hidden /> {TRIAL_FEE_TITLE}
          </h3>
          <p className="mt-2 text-[13px] leading-snug text-white/75">{trialFeeDescription()}</p>
          <p className="mt-1.5 text-[13px] font-semibold leading-snug text-white">{trialFeeTerms()}</p>
        </section>

        {/* the secure payment step — Paystack's own page (Phase 4) */}
        <section className="mt-3 flex items-start gap-3 rounded-[22px] border border-dashed border-neutral-300 p-4">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-neutral-500" aria-hidden />
          <p className="text-[12.5px] leading-snug text-neutral-600">
            <span className="font-semibold text-neutral-900">Card payments only.</span> The free trial needs a debit or credit card: bank transfer, USSD and wallet payments can&apos;t start it. You enter your card on Paystack&apos;s secure page; Frenzsave never sees or stores your card number. Your bank may ask you to confirm the payment.
          </p>
        </section>

        {/* consent */}
        <div className="mt-4 flex items-start gap-3">
          <input id={consentId} type="checkbox" checked={consent} disabled={busy} onChange={(e) => onConsent(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-frenz-violet" />
          <label htmlFor={consentId} className="text-[13px] leading-snug text-neutral-700">
            {trialConsentText(offer, firstCharge)}
          </label>
        </div>

        {state === "unavailable" ? (
          <p role="status" className="mt-3 flex items-start gap-2 rounded-2xl bg-neutral-100 px-3.5 py-3 text-[13px] text-neutral-700">
            <AlertCircle className="mt-px h-4 w-4 shrink-0" aria-hidden /> The free trial isn&apos;t open yet. Nothing was charged.
          </p>
        ) : state === "failed" ? (
          <p role="alert" className="mt-3 flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-3 text-[13px] text-rose-800">
            <AlertCircle className="mt-px h-4 w-4 shrink-0" aria-hidden /> {error || "We couldn't open the secure card check. Please try again."}
          </p>
        ) : null}
      </div>

      {/* the action — always on screen */}
      <div className="shrink-0 border-t border-neutral-100 px-5 pb-3 pt-3">
        <button
          type="button"
          onClick={onConfirm}
          disabled={!consent || busy}
          className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-neutral-950 text-[16px] font-bold text-white shadow-[0_16px_30px_-14px_rgb(0_0_0/0.8)] transition active:scale-[0.98] disabled:opacity-45"
        >
          {busy ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Opening secure card check…
            </>
          ) : (
            <>
              <Lock className="h-4 w-4" aria-hidden /> Verify card to claim free trial
            </>
          )}
        </button>
        {/* the one place the fee's amount shows; Paystack's checkout then shows it in naira */}
        <p className="mt-1.5 text-center text-[12px] font-medium text-neutral-500">{trialFeeAppliedLabel(offer.fee, offer.feeShown)}</p>
        <p className="mt-0.5 text-center text-[11.5px] text-neutral-400">Cancel anytime in Account → Plan. You keep {offer.planName} until the trial ends.</p>
      </div>
    </div>
  );
}

function Term({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2">
      <dt className="shrink-0 text-neutral-500">{label}</dt>
      <dd className={cn("text-right", strong ? "font-bold tabular-nums" : "font-medium")}>{value}</dd>
    </div>
  );
}

/** The sheet itself: full screen on a phone, the same frame as the daily-limit upgrade (white, portaled). */
export function ProTrialSheet({ offer, onClose }: { offer: ProTrialOffer; onClose: () => void }) {
  const [now] = useState(() => Date.now());
  const [state, setState] = useState<TrialSheetState>("review");
  const [error, setError] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);

  // Escape closes; the page behind does not scroll
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = prev;
    };
  }, [onClose]);

  const confirm = async () => {
    if (!consent) return;
    setState("submitting");
    setError(null);
    const out = await startProTrial().catch(() => ({ kind: "failed" as const, message: "" }));
    if (out.kind === "redirect") {
      // Paystack's secure page: the card, and any bank check, happen there. The state stays "submitting" while it loads.
      window.location.href = out.url;
      return;
    }
    if (out.kind === "unavailable") {
      setState("unavailable");
      return;
    }
    setError(out.message || null);
    setState("failed");
  };

  return (
    <Portal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pro-trial-title"
        className="fixed inset-0 z-[150] overscroll-contain bg-white animate-in fade-in duration-200 motion-reduce:animate-none"
        style={{ paddingTop: "var(--frenz-safe-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <ProTrialSheetBody offer={offer} now={now} state={state} error={error} consent={consent} onConsent={setConsent} onConfirm={() => void confirm()} onClose={onClose} />
      </div>
    </Portal>
  );
}
