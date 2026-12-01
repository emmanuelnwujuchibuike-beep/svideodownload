"use client";

import { Check, Loader2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Portal } from "@/components/ui/portal";
import { subscriptionPriceLabel, TRIAL_FEE_TITLE, type ProTrialStatus } from "@/lib/trial/pro-trial";

import { LocalTrialDate } from "./local-date";
import { cancelProTrial } from "./trial-adapter";

/**
 * Cancelling a running trial (Phase 2, UI only): it stops the scheduled subscription charge and Pro stays on until
 * the trial's end. Never "lose access now". The action is the Phase 4 boundary (trial-adapter.ts cancelProTrial);
 * until then it answers "not available yet, nothing changed".
 */
export type CancelState = "confirm" | "submitting" | "done" | "unavailable" | "failed";

export function ProTrialCancelBody({ trial, state, onConfirm, onKeep }: { trial: Pick<ProTrialStatus, "planName" | "endsAt" | "subscription" | "interval">; state: CancelState; onConfirm: () => void; onKeep: () => void }) {
  const busy = state === "submitting";
  if (state === "done") {
    return (
      <div className="text-center">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
          <Check className="h-5 w-5" strokeWidth={2.6} />
        </span>
        <h2 id="pro-trial-cancel-title" className="mt-3 text-[19px] font-extrabold tracking-[-0.02em]">Trial cancelled</h2>
        <p className="mt-1.5 text-[13.5px] leading-snug text-neutral-600">
          You won&apos;t be charged. You keep {trial.planName} until <LocalTrialDate at={trial.endsAt} />.
        </p>
        <button type="button" onClick={onKeep} className="mt-5 h-12 w-full rounded-2xl bg-neutral-950 text-[15px] font-bold text-white active:scale-[0.98]">
          Done
        </button>
      </div>
    );
  }
  return (
    <div>
      <h2 id="pro-trial-cancel-title" className="text-[20px] font-extrabold tracking-[-0.02em]">Cancel your {trial.planName} trial?</h2>
      <ul className="mt-3 space-y-2.5 text-[13.5px] leading-snug text-neutral-700">
        <li className="flex gap-2.5">
          <Dot />
          <span>
            The scheduled {subscriptionPriceLabel(trial)} subscription charge on <LocalTrialDate at={trial.endsAt} /> won&apos;t happen.
          </span>
        </li>
        <li className="flex gap-2.5">
          <Dot />
          <span>
            You keep {trial.planName} until <LocalTrialDate at={trial.endsAt} />. Nothing is removed today.
          </span>
        </li>
        <li className="flex gap-2.5">
          <Dot />
          <span>
            The {TRIAL_FEE_TITLE.toLowerCase()} is not refundable and isn&apos;t credited.
          </span>
        </li>
      </ul>
      {state === "unavailable" ? (
        <p role="status" className="mt-4 rounded-2xl bg-neutral-100 px-3.5 py-3 text-[13px] text-neutral-700">Cancelling isn&apos;t available yet. Nothing changed.</p>
      ) : state === "failed" ? (
        <p role="alert" className="mt-4 rounded-2xl bg-rose-50 px-3.5 py-3 text-[13px] text-rose-800">We couldn&apos;t cancel just now. Nothing changed. Please try again.</p>
      ) : null}
      <div className="mt-5 grid gap-2">
        <button type="button" onClick={onConfirm} disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-neutral-950 text-[15px] font-bold text-white active:scale-[0.98] disabled:opacity-60">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Cancel trial
        </button>
        <button type="button" onClick={onKeep} disabled={busy} className="h-12 w-full rounded-2xl bg-neutral-100 text-[15px] font-semibold text-neutral-800 active:scale-[0.98]">
          Keep my trial
        </button>
      </div>
    </div>
  );
}

function Dot() {
  return <span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-frenz-violet" />;
}

/** The account page's "Cancel trial" button and its confirmation (a sheet on a phone, a card on a wide screen). */
export function ProTrialCancelButton({ trial }: { trial: Pick<ProTrialStatus, "planName" | "endsAt" | "subscription" | "interval"> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<CancelState>("confirm");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const confirm = async () => {
    setState("submitting");
    const out = await cancelProTrial().catch(() => ({ kind: "failed" as const, message: "" }));
    setState(out.kind === "cancelled" ? "done" : out.kind === "unavailable" ? "unavailable" : "failed");
  };
  const close = () => {
    setOpen(false);
    // the Plan page re-reads the trial in place — never a full reload (owner rule: instant, no reload)
    if (state === "done") router.refresh();
    else setState("confirm");
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-10 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-medium transition hover:bg-secondary">
        Cancel trial
      </button>
      {open ? (
        <Portal>
          <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/40 sm:items-center" onClick={(e) => e.target === e.currentTarget && state !== "submitting" && close()}>
            <div role="dialog" aria-modal="true" aria-labelledby="pro-trial-cancel-title" className="relative w-full max-w-md rounded-t-[28px] bg-white p-6 text-neutral-950 animate-in slide-in-from-bottom-4 fade-in duration-200 motion-reduce:animate-none sm:rounded-[28px]" style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}>
              <button type="button" onClick={close} aria-label="Close" className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-neutral-100 text-neutral-600">
                <X className="h-4 w-4" />
              </button>
              <ProTrialCancelBody trial={trial} state={state} onConfirm={() => void confirm()} onKeep={close} />
            </div>
          </div>
        </Portal>
      ) : null}
    </>
  );
}
