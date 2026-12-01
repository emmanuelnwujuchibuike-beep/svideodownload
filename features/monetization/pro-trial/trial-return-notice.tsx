import { cn } from "@/lib/utils";

/*
  The return from Paystack's card check on Account → Plan (Phase 2 UI). Its own file, with no client imports (Phase 3):
  the Plan page reads the parameter and draws this notice without pulling the trial's client code into its first load.
*/

/** Back from Paystack's card check (?trial=success|cancelled|failed). The URL proves nothing: only `confirmed` (the engine's status) says the trial is on. */
export function ProTrialReturnNotice({ result, confirmed }: { result: "success" | "cancelled" | "failed"; confirmed: boolean }) {
  const copy =
    result === "success"
      ? confirmed
        ? { title: "Your Pro trial is active", body: "Your card was verified. Enjoy Pro — your trial details are below.", tone: "ok" as const }
        : { title: "Confirming your card check", body: "This usually takes under a minute. Your trial appears here once the payment is confirmed. Refresh the page to check.", tone: "wait" as const }
      : result === "cancelled"
        ? { title: "Card check not completed", body: "You left before finishing, so no trial was started.", tone: "wait" as const }
        : { title: "Your card couldn't be verified", body: "No trial was started. You can try again with another card.", tone: "bad" as const };
  return (
    <div role="status" className={cn("mb-4 rounded-2xl border px-4 py-3", copy.tone === "ok" ? "border-emerald-500/25 bg-emerald-500/[0.06]" : copy.tone === "bad" ? "border-rose-500/25 bg-rose-500/[0.05]" : "border-border/60 bg-secondary/40")}>
      <p className="text-sm font-semibold">{copy.title}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{copy.body}</p>
    </div>
  );
}

/**
 * Phase 4C: back from Paystack, the Plan page VERIFIES the reference on the server (lib/trial/engine.ts
 * verifyAndActivateTrial — the same function as the webhook) and shows what was actually decided. A reload is safe: an
 * activated trial is answered from our own row.
 */
export type TrialReturnOutcome = "active" | "pending" | "failed" | "abandoned" | "not_reusable" | "refused" | "unavailable";
const VERIFIED: Record<TrialReturnOutcome, { title: string; body: string; tone: "ok" | "wait" | "bad" }> = {
  active: { title: "Your Pro trial is active", body: "Your card was verified. Your trial details are below.", tone: "ok" },
  pending: { title: "Confirming your card check", body: "Paystack hasn't confirmed the payment yet. Refresh this page in a minute. No trial starts until it is confirmed.", tone: "wait" },
  failed: { title: "Your card couldn't be verified", body: "The payment didn't go through, so no trial was started and your free trial is still available.", tone: "bad" },
  abandoned: { title: "Card check not completed", body: "You left before finishing, so nothing was charged and no trial was started. Your free trial is still available.", tone: "wait" },
  not_reusable: {
    title: "This card can't be used for the trial",
    body: "The card check was charged, but your bank doesn't allow this card to be charged again automatically, so the trial couldn't start. The card validity and fraud prevention fee is not refundable and isn't credited toward Pro. Your free trial is still available with a different debit or credit card.",
    tone: "bad",
  },
  refused: { title: "Your trial couldn't start", body: "The card check couldn't start a trial on this account (it may already have used its trial, or have another active plan). The card validity and fraud prevention fee is not refundable.", tone: "bad" },
  unavailable: { title: "We couldn't check the payment right now", body: "Nothing was charged twice. Refresh this page in a moment.", tone: "wait" },
};

export function ProTrialVerifiedNotice({ outcome }: { outcome: TrialReturnOutcome }) {
  const copy = VERIFIED[outcome];
  return (
    <div role="status" className={cn("mb-4 rounded-2xl border px-4 py-3", copy.tone === "ok" ? "border-emerald-500/25 bg-emerald-500/[0.06]" : copy.tone === "bad" ? "border-rose-500/25 bg-rose-500/[0.05]" : "border-border/60 bg-secondary/40")}>
      <p className="text-sm font-semibold">{copy.title}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{copy.body}</p>
    </div>
  );
}

/** Our card-check reference on Paystack's return (`reference` or the older `trxref`), when it is one. */
export function trialReturnReference(params: { reference?: string | string[]; trxref?: string | string[] }): string | null {
  const raw = [params.reference, params.trxref].map((v) => (Array.isArray(v) ? v[0] : v)).find((v) => typeof v === "string" && v.trim());
  const ref = raw?.trim() ?? "";
  return /^frenz_trial_[0-9a-f]{32}$/.test(ref) ? ref : null;
}

/** The `trial` return parameter, when it is one of ours. */
export function trialReturnResult(v: string | string[] | undefined): "success" | "cancelled" | "failed" | null {
  const s = Array.isArray(v) ? v[0] : v;
  return s === "success" || s === "cancelled" || s === "failed" ? s : null;
}
