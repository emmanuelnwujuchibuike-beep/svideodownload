"use client";

import { Info } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { useSensitiveAction } from "@/features/admin/use-sensitive-action";
import { ProTrialButton } from "@/features/monetization/pro-trial/trial-offer";
import { ProTrialCancelBody, type CancelState } from "@/features/monetization/pro-trial/trial-cancel";
import { ProTrialSheetBody, type TrialSheetState } from "@/features/monetization/pro-trial/trial-sheet";
import { ProTrialReturnNotice } from "@/features/monetization/pro-trial/trial-return-notice";
import { ProTrialStatusCard } from "@/features/monetization/pro-trial/trial-status-card";
import {
  clampTrialDays,
  dollarsToCents,
  durationChangePreview,
  formatTrialDate,
  formatTrialMoney,
  PRO_TRIAL_DEFAULT_DAYS,
  PRO_TRIAL_FEE_BOUNDS,
  PRO_TRIAL_FEE_DEFAULTS,
  PRO_TRIAL_MAX_DAYS,
  PRO_TRIAL_MIN_DAYS,
  trialEndDate,
  trialFees,
  trialFeeAppliedLabel,
  trialFeeDescription,
  trialFeeRefusalText,
  trialFeeTerms,
  TRIAL_FEE_TITLE,
  validateTrialFee,
  type BillingInterval,
  type ProTrialOffer,
  type ProTrialState,
  type ProTrialStatus,
  type TrialMoney,
} from "@/lib/trial/pro-trial";
import { cn } from "@/lib/utils";

import { Row, Section } from "./ad-growth-ui";

/**
 * Admin → Pricing → Pro free trial — ITS OWN TAB (owner rule: every admin feature gets its own tab).
 *
 * Phase 4C (owner-approved 2026-12-01): the configuration is saved for real (GET/POST /api/admin/pro-trial — the POST
 * asks for the admin password again, useSensitiveAction), the statistics are real, and the OWNER-ONLY PILOT lives here:
 * an allowlist of account ids (your own with one tap — the server uses your session, never a typed email), its own
 * switch, and a Stop button that ends new attempts at once. The trial for everybody stays locked off in this phase.
 */
export interface TrialPreviewPlan {
  planName: string;
  subscription: TrialMoney | null;
  interval: BillingInterval | null;
  display: string;
}

const DAY_MS = 86_400_000;

type Loaded = {
  config: { enabled: boolean; durationDays: number; feeUsdCents: number; ngnPerUsd: number; markets: string[]; notify: Record<string, boolean>; pilot: { enabled: boolean; userIds: string[] } };
  stats: { attempts: number; byStatus: Record<string, number>; activated: number; suspiciousAlerts: number } | null;
  me: string;
  paystack: { mode: string; ready: boolean; problem: string | null };
  globalLocked: boolean;
};

export function ProTrialSettings({ plan }: { plan: TrialPreviewPlan }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const { sensitiveFetch, reauthPrompt } = useSensitiveAction();

  const [draft, setDraft] = useState(String(PRO_TRIAL_DEFAULT_DAYS));
  const [feeDraft, setFeeDraft] = useState((PRO_TRIAL_FEE_DEFAULTS.feeUsdCents / 100).toFixed(2));
  const [rateDraft, setRateDraft] = useState(String(PRO_TRIAL_FEE_DEFAULTS.ngnPerUsd));

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/pro-trial", { cache: "no-store" }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as Loaded | null;
    if (!res?.ok || !j?.config) {
      setLoadFailed(true);
      return;
    }
    setData(j);
    setDraft(String(j.config.durationDays));
    setFeeDraft((j.config.feeUsdCents / 100).toFixed(2));
    setRateDraft(String(j.config.ngnPerUsd));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const saved = data?.config.durationDays ?? PRO_TRIAL_DEFAULT_DAYS;
  const n = Number(draft);
  const valid = draft.trim() !== "" && Number.isInteger(n) && n >= PRO_TRIAL_MIN_DAYS && n <= PRO_TRIAL_MAX_DAYS;
  const days = valid ? n : clampTrialDays(n);

  // D3: the same strict check the server runs — whole cents, a whole-kobo naira charge, at least ₦50. Never rounded.
  const feeCents = dollarsToCents(feeDraft);
  const rate = rateDraft.trim() === "" ? Number.NaN : Number(rateDraft);
  const feeCheck = validateTrialFee({ feeUsdCents: feeCents ?? Number.NaN, ngnPerUsd: rate });
  const feeValid = feeCheck.ok || (feeCheck.reason !== "fee_not_whole_cents" && feeCheck.reason !== "fee_out_of_range");
  const rateValid = feeCheck.ok || (feeCheck.reason !== "rate_out_of_range" && feeCheck.reason !== "rate_too_precise");
  const fees = feeCheck.ok ? { fee: feeCheck.fee, feeShown: feeCheck.feeShown } : trialFees(PRO_TRIAL_FEE_DEFAULTS);

  const save = async (patch: Record<string, unknown>, okText: string) => {
    setBusy(true);
    setNote(null);
    const res = await sensitiveFetch("/api/admin/pro-trial", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ patch }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string; movedTrials?: number } | null;
    setBusy(false);
    if (!res?.ok || !j?.ok) {
      setNote({ ok: false, text: j?.error ?? "Couldn't save. Nothing changed." });
      return;
    }
    setNote({ ok: true, text: `${okText}${j.movedTrials ? ` · ${j.movedTrials} running trial(s) re-dated` : ""}` });
    await load();
  };

  if (loadFailed) return <p className="text-sm text-muted-foreground">Couldn&apos;t load the Pro free trial settings. Try again in a moment.</p>;
  if (!data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const pilot = data.config.pilot;
  const meListed = pilot.userIds.includes(data.me);
  const canSaveConfig = valid && feeCheck.ok && !busy;
  const s = data.stats;
  const count = (...keys: string[]) => (s ? keys.reduce((t, k) => t + (s.byStatus[k] ?? 0), 0) : null);

  return (
    <div className="space-y-4">
      {reauthPrompt}
      <p className="text-sm text-muted-foreground">
        A card-verified free trial of {plan.planName}. The member pays a one-time card check ({formatTrialMoney(fees.fee)}, about {formatTrialMoney(fees.feeShown)}), gets {plan.planName} for the trial, and the existing {plan.planName} plan charges when it ends unless they cancel.
      </p>

      <p role="status" className="flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-3 text-[13px] text-amber-900 dark:text-amber-200">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>
          <strong>Owner-only pilot phase.</strong> The trial is closed to members. Only accounts on the pilot list below can start it, and only while the pilot is on. The first Pro charge after a trial is not built yet — nobody is charged when a trial ends.
        </span>
      </p>
      {note ? <p role="status" className={note.ok ? "text-sm text-emerald-700 dark:text-emerald-300" : "text-sm text-rose-700 dark:text-rose-300"}>{note.text}</p> : null}

      <Section title="Owner-only pilot" hint="Live Paystack, your own card, one account at a time. Each payment is started by you, on the trial page.">
        <Row label="Pilot is on">
          <span className="flex items-center gap-2">
            <span className={cn("text-sm font-semibold", pilot.enabled ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground")}>{pilot.enabled ? "On" : "Off"}</span>
            {pilot.enabled ? (
              <button type="button" disabled={busy} onClick={() => void save({ pilot: { ...pilot, enabled: false } }, "Pilot stopped — no new attempts")} className="min-h-[2.5rem] rounded-xl bg-rose-600 px-3 text-[13px] font-semibold text-white disabled:opacity-40">
                Stop pilot now
              </button>
            ) : (
              <button type="button" disabled={busy || pilot.userIds.length === 0} onClick={() => void save({ pilot: { ...pilot, enabled: true } }, "Pilot on")} className="min-h-[2.5rem] rounded-xl bg-foreground px-3 text-[13px] font-semibold text-background disabled:opacity-40">
                Turn pilot on
              </button>
            )}
          </span>
        </Row>
        <Row label="Pilot accounts">
          <span className="text-right text-[12px] tabular-nums text-muted-foreground">{pilot.userIds.length ? pilot.userIds.map((id) => (id === data.me ? `${id} (you)` : id)).join(", ") : "None"}</span>
        </Row>
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          {meListed ? (
            <button type="button" disabled={busy} onClick={() => void save({ pilot: { enabled: pilot.userIds.length > 1 ? pilot.enabled : false, userIds: pilot.userIds.filter((id) => id !== data.me) } }, "Your account was removed from the pilot")} className="min-h-[2.5rem] rounded-xl border border-border px-3 text-[13px] font-semibold">
              Remove my account
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={() => void save({ pilot: { ...pilot, userIds: [...pilot.userIds, data.me] } }, "Your account was added to the pilot")} className="min-h-[2.5rem] rounded-xl border border-border px-3 text-[13px] font-semibold">
              Add my account ({data.me.slice(0, 8)}…)
            </button>
          )}
        </div>
        <p className="mt-2 text-[11.5px] text-muted-foreground">
          Paystack: {data.paystack.mode} mode · {data.paystack.ready ? "key ready" : `not ready (${data.paystack.problem})`}. The trial is offered only in {data.config.markets.join(", ")} — your connection must come from there.
        </p>
      </Section>

      <Section title="Trial configuration" hint="Validated and audited on the server. Saving asks for your password.">
        <Row label="Offer the trial to everyone">
          <input type="checkbox" className="h-5 w-5" checked={false} disabled aria-describedby="pro-trial-locked" onChange={() => undefined} />
        </Row>
        <p id="pro-trial-locked" className="pb-2 text-[11.5px] text-muted-foreground">Locked off until the pilot is reviewed and a later phase is approved.</p>
        <Row label="Trial duration (days)">
          <NumberField value={draft} onChange={setDraft} invalid={!valid} min={PRO_TRIAL_MIN_DAYS} max={PRO_TRIAL_MAX_DAYS} step={1} />
        </Row>
        {!valid ? <Invalid text={`A whole number of days from ${PRO_TRIAL_MIN_DAYS} to ${PRO_TRIAL_MAX_DAYS}.`} /> : null}
        <Row label="Card check fee (US$, shown second)">
          <NumberField value={feeDraft} onChange={setFeeDraft} invalid={!feeValid} min={PRO_TRIAL_FEE_BOUNDS.minUsdCents / 100} max={PRO_TRIAL_FEE_BOUNDS.maxUsdCents / 100} step={0.01} prefix="$" />
        </Row>
        {!feeCheck.ok && !feeValid ? <Invalid text={trialFeeRefusalText(feeCheck.reason)} /> : null}
        <Row label="Rate (₦ per US dollar)">
          <NumberField value={rateDraft} onChange={setRateDraft} invalid={!rateValid} min={PRO_TRIAL_FEE_BOUNDS.minRate} max={PRO_TRIAL_FEE_BOUNDS.maxRate} step={1} prefix="₦" />
        </Row>
        {!feeCheck.ok && feeValid && !rateValid ? <Invalid text={trialFeeRefusalText(feeCheck.reason)} /> : null}
        <Row label="Paystack charges">
          <span className="text-sm font-semibold tabular-nums">{feeCheck.ok ? formatTrialMoney(feeCheck.fee) : "—"} <span className="font-normal text-muted-foreground">= fee × rate, in naira</span></span>
        </Row>
        {!feeCheck.ok && feeValid && rateValid ? <Invalid text={trialFeeRefusalText(feeCheck.reason)} /> : null}
        <div className="mt-2 rounded-xl bg-secondary/50 p-3">
          <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">What members read about the fee</p>
          <p className="mt-1.5 text-sm font-semibold">{TRIAL_FEE_TITLE}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{trialFeeDescription()}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">Under the verify button: <span className="font-medium text-foreground">{trialFeeAppliedLabel(fees.fee, fees.feeShown)}</span></p>
          <p className="mt-1 text-[13px] text-muted-foreground">{trialFeeTerms()}</p>
        </div>
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            disabled={!canSaveConfig}
            onClick={() => feeCheck.ok && void save({ durationDays: n, feeUsdCents: feeCheck.feeShown.amountMinor, ngnPerUsd: rate }, "Saved")}
            className="min-h-[2.5rem] rounded-xl bg-foreground px-4 text-[13px] font-semibold text-background disabled:opacity-40"
          >
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
        <p className="mt-2 text-[11.5px] text-muted-foreground">
          The subscription after the trial is the existing {plan.planName} plan at its own Paystack price and interval. No second plan is created.
        </p>
      </Section>

      <DurationRule saved={saved} next={days} />

      <Section title="Trial overview" hint="Real counts from the database. Nothing is estimated.">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {(
            [
              ["Card checks started", s ? s.attempts : null],
              ["Trials activated", s ? s.activated : null],
              ["Active trials", count("active")],
              ["Cancelled", count("cancelled")],
              ["Expired", count("expired")],
              ["Converted to paid", count("converted")],
              ["Failed card checks", count("failed")],
              ["Cards not reusable", count("not_reusable")],
              ["Conversion failed / needs member", count("conversion_failed", "action_required")],
              ["Suspicious-activity alerts", s ? s.suspiciousAlerts : null],
            ] as [string, number | null][]
          ).map(([label, value]) => (
            <div key={label} className="rounded-xl border border-border/60 p-3">
              <p className="text-lg font-bold tabular-nums">{value ?? "—"}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{label}</p>
            </div>
          ))}
        </div>
        {!s ? <p className="mt-2 text-[11.5px] text-muted-foreground">Counts couldn&apos;t be read. Nothing is estimated.</p> : null}
      </Section>

      <MemberPreview plan={plan} days={days} fees={fees} />
    </div>
  );
}

/** A small number box in the admin's look (the value is a draft until the engine saves it). */
function NumberField({ value, onChange, invalid, min, max, step, prefix }: { value: string; onChange: (v: string) => void; invalid: boolean; min: number; max: number; step: number; prefix?: string }) {
  return (
    <span className="flex items-center gap-1.5">
      {prefix ? <span className="text-sm text-muted-foreground">{prefix}</span> : null}
      <input type="number" inputMode="decimal" min={min} max={max} step={step} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} className="min-h-[2.5rem] w-28 rounded-xl border border-border bg-background px-3 text-sm tabular-nums" />
    </span>
  );
}

function Invalid({ text }: { text: string }) {
  return <p className="pb-2 text-[12px] text-rose-700 dark:text-rose-300">{text}</p>;
}

/* ───────────────────────── the duration rule, worked through ───────────────────────── */

function DurationRule({ saved, next }: { saved: number; next: number }) {
  const [now] = useState(() => Date.now());
  const startedAt = now - 2 * DAY_MS;
  const p = durationChangePreview({ startedAt, oldDays: saved, newDays: next, now });
  return (
    <Section title="Duration changes apply to running trials" hint="Not only to new ones.">
      <p className="text-[13px] text-muted-foreground">
        Every trial ends at <strong className="text-foreground">its own start date plus the current duration</strong>. A longer duration applies at once. A shorter one never ends a trial before the date its member agreed to be charged, nor within 24 hours of your change — so a change never causes an immediate charge.
      </p>
      <div className="mt-3 rounded-xl border border-border/60 p-3 text-[13px]">
        <p className="font-semibold">Example: a member who started 2 days ago</p>
        <dl className="mt-2 grid gap-1.5">
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Started</dt>
            <dd className="text-right">{formatTrialDate(startedAt)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Ends with {saved} {saved === 1 ? "day" : "days"} (current setting)</dt>
            <dd className="text-right">{formatTrialDate(p.oldEnd)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Would end with {next} {next === 1 ? "day" : "days"} (your change)</dt>
            <dd className="text-right font-semibold">{formatTrialDate(p.newEnd)}</dd>
          </div>
        </dl>
        {p.floored ? <p className="mt-2 text-[12px] text-muted-foreground">Kept at the later date: the member agreed to be charged then, and an end is never moved to within 24 hours of a change.</p> : null}
      </div>
    </Section>
  );
}

/* ───────────────────────── every member screen, previewed ───────────────────────── */

type Screen = "card" | "sheet" | "status" | "cancel" | "return";
const SCREENS: { id: Screen; label: string }[] = [
  { id: "card", label: "Pro card" },
  { id: "sheet", label: "Card check" },
  { id: "status", label: "Plan page" },
  { id: "cancel", label: "Cancel" },
  { id: "return", label: "Return notices" },
];
const SHEET_STATES: TrialSheetState[] = ["review", "submitting", "unavailable", "failed"];
const STATUS_STATES: ProTrialState[] = ["active", "cancelled", "expired", "converted", "payment_failed"];
const CANCEL_STATES: CancelState[] = ["confirm", "submitting", "unavailable", "done"];

function MemberPreview({ plan, days, fees }: { plan: TrialPreviewPlan; days: number; fees: { fee: TrialMoney; feeShown: TrialMoney } }) {
  const [screen, setScreen] = useState<Screen>("card");
  const [sheetState, setSheetState] = useState<TrialSheetState>("review");
  const [statusState, setStatusState] = useState<ProTrialState>("active");
  const [cancelState, setCancelState] = useState<CancelState>("confirm");
  const [consent, setConsent] = useState(false);
  const [now] = useState(() => Date.now());

  const offer: ProTrialOffer | null = useMemo(() => (plan.subscription && plan.interval ? { planName: plan.planName, durationDays: days, fee: fees.fee, feeShown: fees.feeShown, subscription: plan.subscription, interval: plan.interval } : null), [plan, days, fees.fee, fees.feeShown]);

  if (!offer) {
    return (
      <Section title="Member preview" hint="How members will see the trial.">
        <p className="text-[13px] text-muted-foreground">
          The {plan.planName} price in Plans &amp; pricing ({plan.display}) isn&apos;t a plain amount with a monthly or yearly period, so the preview can&apos;t draw it.
        </p>
      </Section>
    );
  }

  const status = sampleStatus(offer, statusState, now);

  return (
    <Section title="Member preview" hint={`Sample dates, not member data. Uses ${plan.display} from Plans & pricing; members see the amount and currency their own payment route charges.`}>
      <Chips value={screen} options={SCREENS} onChange={setScreen} />
      {screen === "sheet" ? <Chips small value={sheetState} options={SHEET_STATES.map((s) => ({ id: s, label: s }))} onChange={setSheetState} /> : null}
      {screen === "status" ? <Chips small value={statusState} options={STATUS_STATES.map((s) => ({ id: s, label: s.replace("_", " ") }))} onChange={setStatusState} /> : null}
      {screen === "cancel" ? <Chips small value={cancelState} options={CANCEL_STATES.map((s) => ({ id: s, label: s }))} onChange={setCancelState} /> : null}

      <div className="mt-3 flex justify-center rounded-2xl bg-secondary/40 p-3 sm:p-5">
        <Frame tall={screen === "sheet"}>
          {screen === "card" ? (
            <div className="p-4">
              <p className="mb-2 text-[11px] text-neutral-400">&quot;Start free trial&quot; beside the main button on every {plan.planName} card and daily-limit card. Tap it to open the application page.</p>
              <div className="flex items-stretch gap-2">
                <div className="flex h-12 min-w-0 flex-1 items-center justify-center rounded-2xl bg-neutral-950 text-sm font-semibold text-white">Upgrade to {plan.planName}</div>
                <ProTrialButton offer={offer} />
              </div>
            </div>
          ) : screen === "sheet" ? (
            <ProTrialSheetBody offer={offer} now={now} state={sheetState} error={null} consent={consent || sheetState === "submitting"} onConsent={setConsent} onConfirm={() => undefined} />
          ) : screen === "status" ? (
            <div className="p-4">
              <ProTrialStatusCard trial={status} now={now} cancelAction={<span className="inline-flex min-h-10 items-center rounded-xl border border-border px-4 text-sm font-medium">Cancel trial</span>} />
            </div>
          ) : screen === "cancel" ? (
            <div className="p-6">
              <ProTrialCancelBody trial={sampleStatus(offer, "active", now)} state={cancelState} onConfirm={() => undefined} onKeep={() => undefined} />
            </div>
          ) : (
            <div className="p-4">
              <ProTrialReturnNotice result="success" confirmed />
              <ProTrialReturnNotice result="success" confirmed={false} />
              <ProTrialReturnNotice result="cancelled" confirmed={false} />
              <ProTrialReturnNotice result="failed" confirmed={false} />
            </div>
          )}
        </Frame>
      </div>
    </Section>
  );
}

/** A sample trial for the preview: started a day ago, on the configured duration. */
function sampleStatus(offer: ProTrialOffer, state: ProTrialState, now: number): ProTrialStatus {
  const startedAt = state === "active" || state === "cancelled" ? now - DAY_MS : now - (offer.durationDays + 1) * DAY_MS;
  const endsAt = trialEndDate(startedAt, offer.durationDays);
  const nextChargeAt = state === "active" ? endsAt : state === "converted" ? new Date(endsAt.getTime() + 30 * DAY_MS) : null;
  return { state, planName: offer.planName, startedAt: new Date(startedAt).toISOString(), endsAt: endsAt.toISOString(), subscription: offer.subscription, interval: offer.interval, nextChargeAt: nextChargeAt ? nextChargeAt.toISOString() : null };
}

function Frame({ tall, children }: { tall?: boolean; children: ReactNode }) {
  return <div className={cn("w-full max-w-[390px] overflow-hidden rounded-[28px] border border-border bg-white text-neutral-950 shadow-sm", tall && "h-[760px]")}>{children}</div>;
}

function Chips<T extends string>({ value, options, onChange, small }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; small?: boolean }) {
  return (
    <div className={cn("flex flex-wrap gap-1.5", small && "mt-2")}>
      {options.map((o) => (
        <button key={o.id} type="button" onClick={() => onChange(o.id)} aria-pressed={value === o.id} className={cn("rounded-full border px-3 font-medium capitalize transition", small ? "min-h-8 text-[12px]" : "min-h-9 text-[13px]", value === o.id ? "border-foreground bg-foreground text-background" : "border-border bg-background text-muted-foreground hover:bg-secondary")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
