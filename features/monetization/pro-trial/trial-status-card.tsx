import { AlertCircle, CheckCircle2, Crown, Hourglass, XCircle } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { formatTrialMoney, intervalLabel, subscriptionPriceLabel, trialTimeLeft, type ProTrialState, type ProTrialStatus } from "@/lib/trial/pro-trial";
import { cn } from "@/lib/utils";

import { LocalTrialDate } from "./local-date";

/**
 * The member's trial on Account → Plan (Phase 2, UI only). Drawn from the engine's status (lib/trial/pro-trial-source.ts
 * getProTrialStatus — none until Phase 4); it SHOWS the trial, it never decides access. Time left is worked out once,
 * when the page renders — no polling.
 */
const HEAD: Record<ProTrialState, { title: string; chip: string; tone: "live" | "muted" | "warn"; Icon: typeof Crown }> = {
  active: { title: "Pro Trial Active", chip: "Trial", tone: "live", Icon: Hourglass },
  cancelled: { title: "Pro Trial Cancelled", chip: "Ends soon", tone: "muted", Icon: XCircle },
  expired: { title: "Pro Trial Ended", chip: "Ended", tone: "muted", Icon: XCircle },
  converted: { title: "Pro Subscription Active", chip: "Subscribed", tone: "live", Icon: CheckCircle2 },
  payment_failed: { title: "Subscription Payment Failed", chip: "Action needed", tone: "warn", Icon: AlertCircle },
};

/** `cancelAction`: the page passes <ProTrialCancelButton /> (trial-cancel.tsx) — shown only while the trial is active. */
export function ProTrialStatusCard({ trial, now, cancelAction }: { trial: ProTrialStatus; now: number; cancelAction?: ReactNode }) {
  const head = HEAD[trial.state];
  const running = trial.state === "active" || trial.state === "cancelled";
  const price = subscriptionPriceLabel(trial);

  let line: ReactNode;
  if (trial.state === "active") line = <>{trialTimeLeft(trial.endsAt, now)}. Then {price} unless you cancel.</>;
  else if (trial.state === "cancelled")
    line = (
      <>
        You keep {trial.planName} until <LocalTrialDate at={trial.endsAt} />. You won&apos;t be charged.
      </>
    );
  else if (trial.state === "expired")
    line = (
      <>
        Your trial ended on <LocalTrialDate at={trial.endsAt} withTime={false} />. No subscription is running.
      </>
    );
  else if (trial.state === "converted") line = <>Your trial ended and your {trial.planName} subscription started.</>;
  else line = <>The {formatTrialMoney(trial.subscription)} subscription charge didn&apos;t go through, so your {trial.planName} subscription hasn&apos;t started.</>;

  return (
    <section aria-labelledby="pro-trial-status" className={cn("rounded-2xl border p-4", head.tone === "warn" ? "border-rose-500/25 bg-rose-500/[0.04]" : head.tone === "live" ? "border-frenz-violet/25 bg-frenz-violet/[0.04]" : "border-border/60 bg-secondary/30")}>
      <div className="flex items-start gap-3">
        <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", head.tone === "warn" ? "bg-rose-500/10 text-rose-600" : head.tone === "live" ? "bg-gradient-to-br from-frenz-blue to-frenz-violet text-white" : "bg-secondary text-muted-foreground")}>
          <head.Icon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="pro-trial-status" className="text-sm font-semibold">{head.title}</h2>
            <span className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide", head.tone === "warn" ? "bg-rose-500/10 text-rose-700 dark:text-rose-300" : head.tone === "live" ? "bg-frenz-violet/10 text-frenz-violet" : "bg-secondary text-muted-foreground")}>{head.chip}</span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">{line}</p>
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-border/50 pt-3 text-xs sm:grid-cols-3">
        <Fact label="Trial started" value={<LocalTrialDate at={trial.startedAt} withTime={false} />} />
        <Fact label={running ? "Trial ends" : "Trial ended"} value={<LocalTrialDate at={trial.endsAt} />} />
        {running ? <Fact label="Time left" value={trialTimeLeft(trial.endsAt, now)} /> : null}
        <Fact label="Next charge" value={trial.nextChargeAt ? formatTrialMoney(trial.subscription) : "None"} />
        <Fact label="Next charge date" value={trial.nextChargeAt ? <LocalTrialDate at={trial.nextChargeAt} withTime={false} /> : trial.state === "cancelled" ? "None — cancelled" : "None"} />
        <Fact label="Billing interval" value={intervalLabel(trial.interval)} />
        <Fact label="Cancellation" value={trial.state === "cancelled" ? "Cancelled — no charge will be made" : trial.state === "active" ? "Not cancelled — renews automatically" : "—"} wide />
      </dl>

      {trial.state === "active" && cancelAction ? <div className="mt-3 flex justify-end">{cancelAction}</div> : null}
      {trial.state === "payment_failed" || trial.state === "expired" ? (
        <div className="mt-3 flex justify-end">
          <Link href="/pricing#pro" className="inline-flex min-h-10 items-center rounded-xl bg-foreground px-4 text-sm font-semibold text-background">
            Subscribe to {trial.planName} · {price}
          </Link>
        </div>
      ) : null}
    </section>
  );
}

function Fact({ label, value, wide }: { label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2 sm:col-span-3" : undefined}>
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium">{value}</dd>
    </div>
  );
}
