import "server-only";

import { queueFundingAlert } from "@/lib/admin/funding-alerts";
import { getPaystackConfig } from "@/lib/paystack/config";
import { createAdminClient } from "@/lib/supabase/admin";

import { remindTrialCharge, tellTrialChargeFailed, tellTrialConverted } from "./member-notify";
import { scheduleTrialAlert } from "./notify";
import { fetchTrialTransaction, readTrialPlan, trialPaystackKey } from "./paystack";
import type { BillingInterval, TrialMoney } from "./pro-trial";

/*
  ── THE AUTOMATIC PRO CHARGE WHEN A FREE TRIAL ENDS (owner 2026-12-01: "Build the automatic Pro charge after trial") ──

  When an ACTIVE (not cancelled) trial reaches its end:
    1. claim_trial_conversion (0332) locks it: active → converting, with ONE fixed reference per trial
       (frenz_trialconv_<id>). A cancelled trial, a member who already holds another plan, or a trial not yet due is
       never claimed.
    2. The member's saved card (the reusable authorization from the card check) is charged ONCE, server to server
       (Paystack charge_authorization), at the EXISTING Pro plan's own price, in its currency. Paystack refuses a
       repeated reference, so a retry can never charge twice.
    3. success → finish_trial_conversion: the plan row becomes an ordinary Paystack Pro row, paid to the end of one plan
       interval. Then a Paystack SUBSCRIPTION is created on the same card and plan, its first renewal on that date, so
       every later month runs through the existing Paystack renewal sync. If that subscription cannot be created, the
       paid period still ENDS on its date (cancel_at_period_end) — never Pro for free — and the admins are told.
    4. failed (declined, insufficient funds) or needs the member (OTP / 3DS) → recorded; Pro ends at the trial's end.
    5. No answer (network, Paystack 5xx, still pending) → the trial stays "converting" and the next sweep asks Paystack
       about the SAME reference: settled → recorded; never created → charged again with that same reference.

  Runs every 10 minutes in the existing ai-reconcile cron, and the charge's own webhook settles it too — whichever
  comes first; the other finds it already done. The authorization code is never logged or returned.
*/

export const PRO_TRIAL_CONVERSION_PURPOSE = "frenz_pro_trial_conversion";
const BASE = "https://api.paystack.co";
/** A "converting" trial is re-checked with Paystack once this old (the charge call itself times out at 30 s). */
const RESOLVE_AFTER_MS = 5 * 60_000;

/** The end of ONE paid plan interval from `from` (UTC calendar months for monthly and longer). Exported for tests. */
export function addPlanInterval(from: Date, interval: BillingInterval): Date {
  const d = new Date(from.getTime());
  if (interval === "daily") d.setUTCDate(d.getUTCDate() + 1);
  else if (interval === "weekly") d.setUTCDate(d.getUTCDate() + 7);
  else {
    const months = interval === "monthly" ? 1 : interval === "quarterly" ? 3 : interval === "biannually" ? 6 : 12;
    d.setUTCMonth(d.getUTCMonth() + months);
  }
  return d;
}

const INTERVALS: Record<string, BillingInterval> = { daily: "daily", weekly: "weekly", monthly: "monthly", quarterly: "quarterly", biannually: "biannually", annually: "annually" };

interface ConversionPlan {
  key: string;
  planCode: string;
  price: TrialMoney;
  interval: BillingInterval;
}

/** The Pro plan the member consented to: its code, price and interval, read from Paystack (never changed). */
async function conversionPlan(): Promise<ConversionPlan | null> {
  const key = await trialPaystackKey();
  if (!key.ok) return null;
  const planCode = key.mode === "test" ? (process.env.PRO_TRIAL_TEST_PLAN_CODE ?? "").trim() : (await getPaystackConfig()).planPro;
  if (!planCode) return null;
  const plan = await readTrialPlan(key.key, planCode);
  const interval = plan ? INTERVALS[plan.interval] : undefined;
  if (!plan || !interval) return null;
  return { key: key.key, planCode, price: { amountMinor: plan.amountMinor, currency: plan.currency }, interval };
}

async function paystack(key: string, path: string, body: unknown, timeoutMs = 30_000): Promise<{ http: number; json: Record<string, unknown> | null }> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { http: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> | null };
}

/** The exact charge body (exported so tests pin it): the plan's price, our one reference, the saved card. */
export function conversionChargeBody(o: { email: string; authorizationCode: string; price: TrialMoney; reference: string; userId: string; trialId: string }): Record<string, unknown> {
  return {
    email: o.email,
    amount: o.price.amountMinor,
    currency: o.price.currency,
    authorization_code: o.authorizationCode,
    reference: o.reference,
    metadata: { purpose: PRO_TRIAL_CONVERSION_PURPOSE, user_id: o.userId, trial_id: o.trialId, site_plan: "pro" },
  };
}

export type ChargeResult =
  | { kind: "success"; amount: TrialMoney; paidAt: string }
  | { kind: "failed"; reason: string }
  | { kind: "action_required"; reason: string }
  | { kind: "duplicate" }
  | { kind: "unknown" };

/** Read Paystack's answer to a charge (exported for tests). Only an explicit "success" of the right amount is success. */
export function readChargeAnswer(http: number, json: Record<string, unknown> | null, price: TrialMoney): ChargeResult {
  const msg = String(json?.message ?? "");
  if (http === 400 && /duplicate/i.test(msg)) return { kind: "duplicate" };
  const d = (json?.data ?? null) as Record<string, unknown> | null;
  if (http >= 200 && http < 300 && json?.status === true && d) {
    const status = String(d.status ?? "");
    if (status === "success") {
      const amount = Number(d.amount);
      const currency = String(d.currency ?? "").toUpperCase();
      if (amount !== price.amountMinor || currency !== price.currency) return { kind: "failed", reason: "amount_mismatch" };
      const paid = Date.parse(String(d.paid_at ?? d.transaction_date ?? ""));
      return { kind: "success", amount: { amountMinor: amount, currency }, paidAt: new Date(Number.isFinite(paid) ? paid : Date.now()).toISOString() };
    }
    if (status === "failed" || status === "reversed") return { kind: "failed", reason: String(d.gateway_response ?? status).slice(0, 160) };
    if (/^send_|open_url/.test(status)) return { kind: "action_required", reason: status };
    return { kind: "unknown" }; // pending / ongoing / processing
  }
  if (http >= 400 && http < 500) return { kind: "failed", reason: msg.slice(0, 160) || `refused_${http}` };
  return { kind: "unknown" };
}

interface TrialRow {
  id: string;
  user_id: string;
  status: string;
  conversion_reference: string | null;
  conversion_attempted_at: string | null;
  customer_email: string | null;
  customer_code: string | null;
  authorization_code: string | null;
  card_last4: string | null;
  card_brand: string | null;
  ends_at: string | null;
  /** 0345: how many retries of a declined charge have been made (0 = the first charge) */
  retry_count?: number | null;
}
const ROW = "id, user_id, status, conversion_reference, conversion_attempted_at, customer_email, customer_code, authorization_code, card_last4, card_brand, ends_at, retry_count";

async function charge(plan: ConversionPlan, t: TrialRow, reference: string): Promise<ChargeResult> {
  if (!t.authorization_code || !t.customer_email) return { kind: "failed", reason: "no_saved_card" };
  try {
    const { http, json } = await paystack(plan.key, "/transaction/charge_authorization", conversionChargeBody({ email: t.customer_email, authorizationCode: t.authorization_code, price: plan.price, reference, userId: t.user_id, trialId: t.id }));
    return readChargeAnswer(http, json, plan.price);
  } catch {
    return { kind: "unknown" };
  }
}

/** What Paystack says about our reference: a settled answer, "never created" (safe to charge), or still unknown. */
async function lookup(plan: ConversionPlan, t: TrialRow, reference: string): Promise<ChargeResult | { kind: "not_found" }> {
  const r = await fetchTrialTransaction(plan.key, reference);
  if (!r.ok) return r.notFound ? { kind: "not_found" } : { kind: "unknown" };
  const tx = r.tx;
  if (tx.reference !== reference || String(tx.metadata.trial_id ?? "") !== t.id) return { kind: "unknown" };
  return readChargeAnswer(200, { status: true, data: { status: tx.status, amount: tx.amount, currency: tx.currency, gateway_response: tx.status } }, plan.price);
}

type Settled = "converted" | "failed" | "action_required" | "pending" | "skipped";

/** Record a settled answer. Exactly one caller (sweep or webhook) wins `finish`; only the winner sets up renewals. */
async function settle(plan: ConversionPlan, t: TrialRow, reference: string, res: ChargeResult): Promise<Settled> {
  const db = createAdminClient();
  if (res.kind === "success") {
    const periodEnd = addPlanInterval(new Date(res.paidAt), plan.interval).toISOString();
    const { data, error } = await db.rpc("finish_trial_conversion", { p_trial: t.id, p_outcome: "success", p_amount_minor: res.amount.amountMinor, p_currency: res.amount.currency, p_paid_at: res.paidAt, p_period_end: periodEnd, p_reason: null });
    if (error) return "pending";
    const f = (data ?? {}) as { ok?: boolean; already?: boolean; review?: string };
    if (!f.ok) return "skipped";
    if (f.already) return "converted";
    await scheduleRenewals(plan, t, periodEnd);
    void queueFundingAlert({ reference, userId: t.user_id, purpose: "site_subscription", amountMinor: res.amount.amountMinor, currency: res.amount.currency, provider: "paystack", itemId: "pro" }).catch(() => undefined);
    scheduleTrialAlert("converted", { trialId: t.id, userId: t.user_id, amount: res.amount, reference, cardLast4: t.card_last4, cardBrand: t.card_brand, detail: f.review ? `Review: ${f.review}` : null });
    void tellTrialConverted(t.user_id, t.id, { amount: res.amount, interval: plan.interval, periodEnd });
    return "converted";
  }
  if (res.kind === "failed" || res.kind === "action_required") {
    const { data, error } = await db.rpc("finish_trial_conversion", { p_trial: t.id, p_outcome: res.kind, p_amount_minor: null, p_currency: null, p_paid_at: null, p_period_end: null, p_reason: res.reason });
    if (error) return "pending";
    // 0345: the member and admins are told on the FIRST decline only — the 6-hourly retries are silent until one pays
    if ((data as { ok?: boolean } | null)?.ok && !(t.retry_count ?? 0)) {
      scheduleTrialAlert("conversion_failed", { trialId: t.id, userId: t.user_id, amount: plan.price, reference, reason: res.kind === "failed" ? `Card charge failed: ${res.reason}` : "The bank asked the member to confirm (OTP / 3-D Secure) — they must subscribe themselves", cardLast4: t.card_last4, cardBrand: t.card_brand });
      void tellTrialChargeFailed(t.user_id, t.id, res.kind === "action_required");
    }
    return res.kind;
  }
  return "pending";
}

/**
 * Renewals: a Paystack subscription on the same card and Pro plan, first debit at the end of the paid period. Its
 * subscription.create webhook fills subscription_ref / email_token through the existing sync. If it cannot be created,
 * the paid period ENDS on its date (never Pro for free) and the admins are told.
 */
async function scheduleRenewals(plan: ConversionPlan, t: TrialRow, periodEnd: string): Promise<void> {
  const db = createAdminClient();
  let ok = false;
  try {
    const { http, json } = await paystack(plan.key, "/subscription", { customer: t.customer_code ?? t.customer_email, plan: plan.planCode, authorization: t.authorization_code, start_date: periodEnd });
    const d = (json?.data ?? null) as { subscription_code?: unknown; email_token?: unknown } | null;
    ok = http >= 200 && http < 300 && json?.status === true && typeof d?.subscription_code === "string";
    if (ok) {
      const patch: Record<string, unknown> = { subscription_ref: d!.subscription_code, updated_at: new Date().toISOString() };
      if (typeof d!.email_token === "string") patch.email_token = d!.email_token;
      if (t.customer_code) patch.customer_ref = t.customer_code;
      await db.from("subscriptions").update(patch).eq("user_id", t.user_id).eq("provider", "paystack");
    }
  } catch {
    ok = false;
  }
  if (!ok) {
    await db.from("subscriptions").update({ cancel_at_period_end: true, updated_at: new Date().toISOString() }).eq("user_id", t.user_id).eq("provider", "paystack");
    scheduleTrialAlert("renewal_failed", { trialId: t.id, userId: t.user_id, reference: t.conversion_reference, endsAt: periodEnd, reason: "The first Pro month was charged, but Paystack did not accept the renewal subscription. Pro ends at the end of the paid month unless the member subscribes again." });
  }
}

/** Charge one due trial (claim first — a cancelled, superseded or not-yet-due trial is never charged). */
async function convertOne(plan: ConversionPlan, t: TrialRow): Promise<Settled> {
  const { data, error } = await createAdminClient().rpc("claim_trial_conversion", { p_trial: t.id });
  if (error) return "pending";
  const c = (data ?? {}) as { ok?: boolean; reference?: string };
  if (!c.ok || !c.reference) return "skipped";
  const res = await charge(plan, t, c.reference);
  if (res.kind === "duplicate") return settle(plan, t, c.reference, await lookupSettled(plan, t, c.reference));
  return settle(plan, t, c.reference, res);
}

async function lookupSettled(plan: ConversionPlan, t: TrialRow, reference: string): Promise<ChargeResult> {
  const r = await lookup(plan, t, reference);
  return r.kind === "not_found" || r.kind === "duplicate" ? { kind: "unknown" } : r;
}

/** 0345: a declined card, charged again (every 6 h for 7 days after the trial's end) under a fresh reference. */
async function retryOne(plan: ConversionPlan, t: TrialRow): Promise<Settled> {
  const { data, error } = await createAdminClient().rpc("claim_trial_retry", { p_trial: t.id });
  if (error) return "pending";
  const c = (data ?? {}) as { ok?: boolean; reference?: string; retry?: number };
  if (!c.ok || !c.reference) return "skipped";
  const tr = { ...t, retry_count: c.retry ?? 1, conversion_reference: c.reference };
  const res = await charge(plan, tr, c.reference);
  if (res.kind === "duplicate") return settle(plan, tr, c.reference, await lookupSettled(plan, tr, c.reference));
  return settle(plan, tr, c.reference, res);
}

/** A trial left "converting" by an unanswered charge: ask Paystack about the SAME reference; charge only if it never existed. */
async function resolveOne(plan: ConversionPlan, t: TrialRow): Promise<Settled> {
  const reference = t.conversion_reference;
  if (!reference) return "skipped";
  const r = await lookup(plan, t, reference);
  if (r.kind === "not_found") {
    const res = await charge(plan, t, reference);
    return settle(plan, t, reference, res.kind === "duplicate" ? await lookupSettled(plan, t, reference) : res);
  }
  if (r.kind === "duplicate") return "pending";
  return settle(plan, t, reference, r);
}

export interface ConversionSweep {
  due: number;
  converted: number;
  failed: number;
  actionRequired: number;
  pending: number;
  error?: string;
}

/** The sweep (ai-reconcile, every 10 min): due trials charged, unanswered charges resolved. Bounded; aggregates only. */
export async function convertDueTrials(o: { limit?: number; budgetMs?: number; now?: number } = {}): Promise<ConversionSweep> {
  const out: ConversionSweep = { due: 0, converted: 0, failed: 0, actionRequired: 0, pending: 0 };
  const started = Date.now();
  const now = o.now ?? Date.now();
  const db = createAdminClient();
  const [due, stuck, retries] = await Promise.all([
    db.from("pro_trials").select(ROW).eq("status", "active").lte("ends_at", new Date(now).toISOString()).order("ends_at").limit(o.limit ?? 10),
    db.from("pro_trials").select(ROW).eq("status", "converting").lte("conversion_attempted_at", new Date(now - RESOLVE_AFTER_MS).toISOString()).order("conversion_attempted_at").limit(o.limit ?? 10),
    // 0345: declined cards due their next retry (before 0345 is applied the column is missing: no retries, never an error)
    db.from("pro_trials").select(ROW).eq("status", "conversion_failed").lte("next_retry_at", new Date(now).toISOString()).order("next_retry_at").limit(o.limit ?? 10),
  ]);
  if (due.error || stuck.error) return { ...out, error: "trial conversion read failed" };
  const work = [
    ...((stuck.data ?? []) as TrialRow[]).map((t) => ["resolve", t] as const),
    ...((due.data ?? []) as TrialRow[]).map((t) => ["convert", t] as const),
    ...(retries.error ? [] : ((retries.data ?? []) as TrialRow[]).map((t) => ["retry", t] as const)),
  ];
  out.due = work.length;
  if (!work.length) return out; // nothing due: no Paystack call at all
  const plan = await conversionPlan();
  if (!plan) return { ...out, pending: work.length, error: "Pro plan or Paystack key unavailable" };
  for (const [what, t] of work) {
    if (Date.now() - started > (o.budgetMs ?? 30_000)) {
      out.pending += 1;
      continue;
    }
    const r = what === "resolve" ? await resolveOne(plan, t) : what === "retry" ? await retryOne(plan, t) : await convertOne(plan, t);
    if (r === "converted") out.converted += 1;
    else if (r === "failed") out.failed += 1;
    else if (r === "action_required") out.actionRequired += 1;
    else if (r === "pending") out.pending += 1;
  }
  return out;
}

/**
 * The conversion charge's own webhook (charge.success with our purpose): settle it from Paystack's answer about OUR
 * reference — never from the event body. "retry" = the caller answers 500 so Paystack redelivers.
 */
export async function settleConversionFromWebhook(reference: string): Promise<"converted" | "failed" | "action_required" | "ignored" | "retry"> {
  if (!/^frenz_trialconv_[0-9a-f]{32}(_r\d{1,3})?$/.test(reference)) return "ignored";
  const { data, error } = await createAdminClient().from("pro_trials").select(ROW).eq("conversion_reference", reference).maybeSingle();
  if (error) return "retry";
  const t = data as TrialRow | null;
  if (!t) return "ignored";
  if (t.status !== "converting") return "ignored"; // already settled by the sweep (or never claimed)
  const plan = await conversionPlan();
  if (!plan) return "retry";
  const r = await lookup(plan, t, reference);
  if (r.kind === "not_found" || r.kind === "unknown" || r.kind === "duplicate") return "retry";
  const s = await settle(plan, t, reference, r);
  return s === "pending" ? "retry" : s === "skipped" ? "ignored" : s;
}

/**
 * The reminder the day before the automatic charge (D8): every ACTIVE trial ending within 24 hours whose reminder has
 * not gone yet. Claimed by a conditional write on reminder_sent_at, so each member is reminded exactly once even if
 * two runs overlap. A cancelled trial is never reminded (it will not be charged). Bounded; nothing due = no Paystack call.
 */
export async function sendTrialReminders(o: { limit?: number; now?: number } = {}): Promise<{ due: number; sent: number; error?: string }> {
  const now = o.now ?? Date.now();
  const db = createAdminClient();
  const { data, error } = await db
    .from("pro_trials")
    .select("id, user_id, ends_at")
    .eq("status", "active")
    .is("reminder_sent_at", null)
    .gt("ends_at", new Date(now).toISOString())
    .lte("ends_at", new Date(now + 24 * 3_600_000).toISOString())
    .order("ends_at")
    .limit(o.limit ?? 50);
  if (error) return { due: 0, sent: 0, error: "trial reminder read failed" };
  const rows = (data ?? []) as { id: string; user_id: string; ends_at: string }[];
  if (!rows.length) return { due: 0, sent: 0 };
  const plan = await conversionPlan();
  if (!plan) return { due: rows.length, sent: 0, error: "Pro plan or Paystack key unavailable" };
  let sent = 0;
  for (const r of rows) {
    const { data: claimed } = await db.from("pro_trials").update({ reminder_sent_at: new Date(now).toISOString() }).eq("id", r.id).is("reminder_sent_at", null).select("id");
    if (!claimed || !(claimed as unknown[]).length) continue;
    await remindTrialCharge(r.user_id, r.id, { chargeAt: r.ends_at, price: plan.price, interval: plan.interval });
    sent += 1;
  }
  return { due: rows.length, sent };
}
