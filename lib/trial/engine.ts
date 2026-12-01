import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { subscriptionRowCurrent } from "@/lib/monetization/plan";
import { createAdminClient } from "@/lib/supabase/admin";

import { getPaystackConfig } from "@/lib/paystack/config";
import { normalizePaystackCountries } from "@/lib/ai/credits/wallet-config";
import { getLandingSettings } from "@/lib/landing/settings";

import { getProTrialConfig } from "./config";
import { SUSPICIOUS_TRIAL_RULES, trialAccessFor, type ProTrialConfig } from "./config-rules";
import { scheduleTrialAlert } from "./notify";
import { fetchTrialTransaction, initializeTrialCharge, PRO_TRIAL_PURPOSE, readTrialPlan, trialPaystackKey, type PaystackTrialTransaction } from "./paystack";
import { effectiveTrialEnd, validateTrialFee, type BillingInterval, type ProTrialOffer, type ProTrialState, type ProTrialStatus, type TrialMoney } from "./pro-trial";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE PRO FREE TRIAL ENGINE — FOUNDATION (Phase 4B, owner-approved 2026-11-30)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Server-only. Every state change goes through the 0332 SQL functions, which lock, compare-and-set and enforce the
 * rules in the database itself (one trial per account, never overwriting another provider, cancel vs conversion).
 *
 * NOT in this phase (each needs owner review first): initializing a Paystack payment, the webhook / return-page
 * verification that would CALL activateVerifiedTrial, the conversion charge, and creating a Paystack subscription.
 * Nothing here talks to Paystack, and nothing here trusts a browser: activateVerifiedTrial accepts only facts read
 * from Paystack's own verify response by the server (Phase 4C).
 *
 * 🔒 Nothing this module returns or logs contains an authorization code, an email token or card data beyond last 4 +
 * brand. Logs carry error codes and reasons only.
 */

/* ─────────────────────────────── references & hashing ─────────────────────────────── */

/** Our reference for a card-check attempt: frenz_trial_<32 hex>. Minted ONCE per attempt (the DB keeps one open attempt per member). */
export function newTrialReference(): string {
  return `frenz_trial_${randomUUID().replace(/-/g, "")}`;
}

/** sha256 of Paystack's card signature — alert-only duplicate-card detection (owner D6), never a block, never reversible to a card. */
export function hashCardSignature(signature: string | null | undefined): string | null {
  const s = (signature ?? "").trim();
  return s ? createHash("sha256").update(`frenz_pro_trial_card:${s}`).digest("hex") : null;
}

/** Fire an admin alert without holding the caller (tests replace it). */
let alert = scheduleTrialAlert;
export function __setTrialAlertForTests(fn: typeof scheduleTrialAlert): void {
  alert = fn;
}

/* ─────────────────────────────── eligibility ─────────────────────────────── */

export type TrialIneligible = "disabled" | "market" | "fee_invalid" | "already_used" | "has_plan" | "unavailable";
export type TrialEligibility = { eligible: true; config: ProTrialConfig; fee: TrialMoney; feeShown: TrialMoney } | { eligible: false; reason: TrialIneligible };

/**
 * May this member start a trial checkout now? Read-only. The SQL functions re-check all of it under a lock — this is
 * the friendly early answer (owner D5: check before payment), not the guarantee.
 */
/** "UK" (as an admin may type it) is the United Kingdom, whose ISO code is GB. */
const isoCountry = (c: string) => {
  const u = c.trim().toUpperCase();
  return u === "UK" ? "GB" : u;
};

/**
 * Where the trial is offered (owner 2026-12-01: "the free trial only shows for Nigeria, Ghana or any Paystack accepted
 * country, and not everyone — only countries where a Paystack card works"): the admin's PAYSTACK COUNTRIES (Admin →
 * Frenz AI → wallet, the same list that decides who is offered Paystack at all) plus the trial's own markets. A country
 * outside both gets no offer, so no trial button is drawn. The country is the DEVICE's location first
 * (lib/geo/limit-region.ts), so a VPN cannot move anyone in.
 */
export async function trialMarkets(config: Pick<ProTrialConfig, "markets">): Promise<string[]> {
  let paystack: string[] = [];
  try {
    paystack = normalizePaystackCountries((await getLandingSettings()).frenzAiPlans.wallet.paystackCountries);
  } catch {
    paystack = [];
  }
  return [...new Set([...config.markets, ...paystack].map(isoCountry))];
}

export async function checkTrialEligibility(userId: string, market: string): Promise<TrialEligibility> {
  const config = await getProTrialConfig();
  // the global switch is locked off in Phase 4C — only an account on the owner-only pilot allowlist gets past here
  if (!trialAccessFor(userId, config)) return { eligible: false, reason: "disabled" };
  if (!market || !(await trialMarkets(config)).includes(isoCountry(market))) return { eligible: false, reason: "market" };
  const fee = validateTrialFee(config);
  if (!fee.ok) return { eligible: false, reason: "fee_invalid" };
  const db = createAdminClient();
  const [used, sub] = await Promise.all([
    db.from("pro_trials").select("id").eq("user_id", userId).not("consumed_at", "is", null).limit(1),
    db.from("subscriptions").select("plan, status, provider, current_period_end, cancel_at_period_end").eq("user_id", userId).maybeSingle(),
  ]);
  if (used.error || sub.error) return { eligible: false, reason: "unavailable" };
  if ((used.data ?? []).length) return { eligible: false, reason: "already_used" };
  const row = sub.data as { plan?: string | null; status?: string | null; provider?: string | null; current_period_end?: string | null; cancel_at_period_end?: boolean | null } | null;
  if (row && row.plan !== "free" && row.provider !== "paystack_trial" && subscriptionRowCurrent(row)) return { eligible: false, reason: "has_plan" };
  return { eligible: true, config, fee: fee.fee, feeShown: fee.feeShown };
}

/* ─────────────────────────────── start an attempt ─────────────────────────────── */

export type StartAttempt =
  | { ok: true; reference: string; fee: TrialMoney; feeShown: TrialMoney; durationDays: number }
  | { ok: false; reason: TrialIneligible | "open_attempt" | "invalid"; reference?: string };

/**
 * Record a card-check attempt BEFORE any payment (the fee, the rate and the duration are pinned on the row, so a later
 * admin change never alters a checkout already started). Consumes nothing. Phase 4C initializes the Paystack charge
 * with the returned reference.
 */
export async function startTrialAttempt(userId: string, market: string): Promise<StartAttempt> {
  const e = await checkTrialEligibility(userId, market);
  if (!e.eligible) return { ok: false, reason: e.reason };
  const reference = newTrialReference();
  const { data, error } = await createAdminClient().rpc("begin_pro_trial_attempt", {
    p_user: userId,
    p_reference: reference,
    p_fee_minor: e.fee.amountMinor,
    p_fee_currency: e.fee.currency,
    p_fee_shown_minor: e.feeShown.amountMinor,
    p_fee_shown_currency: e.feeShown.currency,
    p_rate: e.config.ngnPerUsd,
    p_duration_days: e.config.durationDays,
  });
  if (error) {
    console.error("[trial] begin attempt failed", { code: error.code });
    return { ok: false, reason: "unavailable" };
  }
  const r = (data ?? {}) as { ok?: boolean; reason?: string; reference?: string };
  if (!r.ok) {
    const reason = (["already_used", "has_plan", "open_attempt", "invalid"].includes(r.reason ?? "") ? r.reason : "unavailable") as Exclude<StartAttempt, { ok: true }>["reason"];
    return { ok: false, reason, ...(r.reason === "open_attempt" && r.reference ? { reference: r.reference } : {}) };
  }
  return { ok: true, reference, fee: e.fee, feeShown: e.feeShown, durationDays: e.config.durationDays };
}

/* ─────────────────────────────── activation ─────────────────────────────── */

/**
 * 🔴 The facts of a card-check payment AS PAYSTACK REPORTED THEM to our server (GET /transaction/verify/:reference with
 * the secret key — Phase 4C). Never built from a request body, a query string or a redirect: a browser can claim
 * anything.
 */
export interface VerifiedTrialCharge {
  reference: string;
  transactionId: number;
  status: string;
  amountMinor: number;
  currency: string;
  channel: string;
  reusable: boolean;
  customerCode: string | null;
  customerEmail: string | null;
  authorizationCode: string | null;
  cardLast4: string | null;
  cardBrand: string | null;
  cardCountry: string | null;
  cardSignature: string | null;
}

export type ActivateTrial = { ok: true; trialId: string; endsAt: string; already: boolean } | { ok: false; reason: string };

export async function activateVerifiedTrial(v: VerifiedTrialCharge): Promise<ActivateTrial> {
  if (v.status !== "success") return { ok: false, reason: "not_paid" };
  const config = await getProTrialConfig();
  const sigHash = hashCardSignature(v.cardSignature);
  const db = createAdminClient();
  const { data, error } = await db.rpc("activate_pro_trial", {
    p_reference: v.reference,
    p_txn_id: v.transactionId,
    p_amount_minor: v.amountMinor,
    p_currency: v.currency,
    p_channel: v.channel,
    p_reusable: v.reusable,
    p_customer_code: v.customerCode,
    p_customer_email: v.customerEmail,
    p_authorization_code: v.authorizationCode,
    p_card_last4: v.cardLast4,
    p_card_brand: v.cardBrand,
    p_card_country: v.cardCountry,
    p_card_sig_hash: sigHash,
    p_duration_days: config.durationDays,
  });
  if (error) {
    console.error("[trial] activation failed", { code: error.code });
    return { ok: false, reason: "unavailable" };
  }
  const r = (data ?? {}) as { ok?: boolean; reason?: string; id?: string; ends_at?: string; already?: boolean };
  const { data: row } = await db.from("pro_trials").select("id, user_id").eq("reference", v.reference).maybeSingle();
  const trial = row as { id?: string; user_id?: string } | null;
  const facts = { trialId: trial?.id ?? v.reference, userId: trial?.user_id ?? null, reference: v.reference, cardLast4: v.cardLast4, cardBrand: v.cardBrand };
  if (r.ok && r.id && r.ends_at) {
    if (!r.already) alert("activated", { ...facts, endsAt: r.ends_at, amount: { amountMinor: v.amountMinor, currency: v.currency } });
    return { ok: true, trialId: r.id, endsAt: r.ends_at, already: r.already === true };
  }
  const reason = r.reason ?? "refused";
  // the payment succeeded but no trial was activated: tell the admins, and look for a pattern (alert only, D6)
  if (reason === "amount_mismatch" || reason === "not_reusable" || reason === "already_used" || reason === "has_plan") {
    alert("verification_failed", { ...facts, reason });
    if (trial?.user_id) await detectSuspiciousTrialActivity(trial.user_id, sigHash);
  }
  return { ok: false, reason };
}

/**
 * Paystack said the card-check payment failed or was abandoned (Phase 4C calls this from its verified answer). Closes
 * the attempt with no trial consumed (compare-and-set: only an initiated attempt), alerts, and checks for a pattern.
 */
export async function recordFailedTrialVerification(reference: string, outcome: "failed" | "abandoned", reason: string | null): Promise<{ ok: boolean }> {
  const db = createAdminClient();
  const { data, error } = await db.from("pro_trials").update({ status: outcome, failure_reason: (reason ?? outcome).slice(0, 200), updated_at: new Date().toISOString() }).eq("reference", reference).eq("status", "initiated").select("id, user_id");
  if (error) return { ok: false };
  const row = (data ?? [])[0] as { id: string; user_id: string } | undefined;
  if (row && outcome === "failed") {
    alert("verification_failed", { trialId: row.id, userId: row.user_id, reference, reason: reason ?? "failed" });
    await detectSuspiciousTrialActivity(row.user_id, null);
  }
  return { ok: true };
}

/* ─────────────────────────────── cancel ─────────────────────────────── */

export type CancelTrial = { ok: true; endsAt: string; already: boolean } | { ok: false; reason: string };

/** The member cancels THEIR trial (the session's user id — never an id from the request body). Pro stays to the end. */
export async function cancelTrial(userId: string): Promise<CancelTrial> {
  const { data, error } = await createAdminClient().rpc("cancel_pro_trial", { p_user: userId });
  if (error) {
    console.error("[trial] cancel failed", { code: error.code });
    return { ok: false, reason: "unavailable" };
  }
  const r = (data ?? {}) as { ok?: boolean; reason?: string; id?: string; ends_at?: string; already?: boolean };
  if (!r.ok || !r.ends_at) return { ok: false, reason: r.reason ?? "refused" };
  if (!r.already && r.id) alert("cancelled", { trialId: r.id, userId, endsAt: r.ends_at });
  return { ok: true, endsAt: r.ends_at, already: r.already === true };
}

/* ─────────────────────────────── conversion state (no charge in this phase) ─────────────────────────────── */

/** Claim a due trial for its conversion (active → converting). The CHARGE itself is a later, owner-approved phase. */
export async function claimTrialConversion(trialId: string): Promise<{ ok: true; reference: string } | { ok: false; reason: string }> {
  const { data, error } = await createAdminClient().rpc("claim_trial_conversion", { p_trial: trialId });
  if (error) return { ok: false, reason: "unavailable" };
  const r = (data ?? {}) as { ok?: boolean; reason?: string; reference?: string };
  return r.ok && r.reference ? { ok: true, reference: r.reference } : { ok: false, reason: r.reason ?? "refused" };
}

export type ConversionOutcome = { outcome: "success"; amount: TrialMoney; paidAt: string; periodEnd: string } | { outcome: "failed" | "action_required"; reason: string };

/** Record a claimed conversion's outcome (verified by the server in a later phase). */
export async function finishTrialConversion(trialId: string, o: ConversionOutcome): Promise<{ ok: boolean; reason?: string; review?: string }> {
  const { data, error } = await createAdminClient().rpc("finish_trial_conversion", {
    p_trial: trialId,
    p_outcome: o.outcome,
    p_amount_minor: o.outcome === "success" ? o.amount.amountMinor : null,
    p_currency: o.outcome === "success" ? o.amount.currency : null,
    p_paid_at: o.outcome === "success" ? o.paidAt : null,
    p_period_end: o.outcome === "success" ? o.periodEnd : null,
    p_reason: o.outcome === "success" ? null : o.reason,
  });
  if (error) return { ok: false, reason: "unavailable" };
  const r = (data ?? {}) as { ok?: boolean; reason?: string; review?: string; already?: boolean };
  return { ok: r.ok === true, reason: r.reason, review: r.review };
}

/** Close ended trials (cancelled past their end; never-converted past end + grace). Never touches another provider. */
export async function expireTrials(limit = 200): Promise<number | null> {
  const { data, error } = await createAdminClient().rpc("expire_pro_trials", { p_limit: limit });
  if (error) {
    console.error("[trial] expiry sweep failed", { code: error.code });
    return null;
  }
  return Number(data ?? 0);
}

/* ─────────────────────────────── suspicious activity (alert only, D6) ─────────────────────────────── */

export interface SuspiciousSignals {
  accountFailures: number;
  cardAccounts: number;
  flagged: ("account_failures" | "shared_card")[];
}

/**
 * ≥ 3 failed / non-reusable attempts on one account in 24 h, or one card signature on ≥ 3 accounts in 7 days → one
 * admin alert per account (or card) per day. NEVER blocks, bans or rejects anyone (owner D6).
 */
export async function detectSuspiciousTrialActivity(userId: string, sigHash: string | null, now = Date.now()): Promise<SuspiciousSignals> {
  const db = createAdminClient();
  const R = SUSPICIOUS_TRIAL_RULES;
  const since = new Date(now - R.accountWindowHours * 3_600_000).toISOString();
  const out: SuspiciousSignals = { accountFailures: 0, cardAccounts: 0, flagged: [] };
  try {
    const { count } = await db.from("pro_trials").select("id", { count: "exact", head: true }).eq("user_id", userId).in("status", ["failed", "not_reusable"]).gte("updated_at", since);
    out.accountFailures = count ?? 0;
    if (sigHash) {
      const { data } = await db.from("pro_trials").select("user_id").eq("card_sig_hash", sigHash).gte("created_at", new Date(now - R.cardWindowDays * 86_400_000).toISOString()).limit(200);
      out.cardAccounts = new Set(((data ?? []) as { user_id: string }[]).map((r) => r.user_id)).size;
    }
  } catch {
    return out;
  }
  const day = new Date(now).toISOString().slice(0, 10);
  if (out.accountFailures >= R.accountFailures) {
    out.flagged.push("account_failures");
    alert("suspicious", { trialId: `account-${userId}`, userId, dedupeSuffix: day, detail: `${out.accountFailures} failed or non-reusable card checks on this account in ${R.accountWindowHours} hours. Alert only — nothing was blocked.` });
  }
  if (sigHash && out.cardAccounts >= R.cardAccounts) {
    out.flagged.push("shared_card");
    alert("suspicious", { trialId: `card-${sigHash.slice(0, 16)}`, userId, dedupeSuffix: day, detail: `The same card was used for trials on ${out.cardAccounts} accounts in ${R.cardWindowDays} days. Alert only — nothing was blocked.` });
  }
  return out;
}

/* ─────────────────────────────── the member's trial, safely ─────────────────────────────── */

/** A member's trial with NO credentials: only what the Plan page may show. */
export interface TrialRecordView {
  id: string;
  status: string;
  startedAt: string | null;
  consentedChargeAt: string | null;
  endsAt: string | null;
  cancelledAt: string | null;
  convertedAt: string | null;
  cardLast4: string | null;
  cardBrand: string | null;
}

/** The columns a member-facing read may select — never authorization_code, email tokens, customer email or card hash. */
export const TRIAL_VIEW_COLUMNS = "id, status, started_at, consented_charge_at, ends_at, cancelled_at, converted_at, card_last4, card_brand";

export async function getTrialRecordForMember(userId: string): Promise<TrialRecordView | null> {
  const { data, error } = await createAdminClient().from("pro_trials").select(TRIAL_VIEW_COLUMNS).eq("user_id", userId).not("consumed_at", "is", null).maybeSingle();
  if (error || !data) return null;
  const r = data as Record<string, string | null | undefined>;
  const s = (k: string) => r[k] ?? null;
  return { id: String(r.id), status: String(r.status), startedAt: s("started_at"), consentedChargeAt: s("consented_charge_at"), endsAt: s("ends_at"), cancelledAt: s("cancelled_at"), convertedAt: s("converted_at"), cardLast4: s("card_last4"), cardBrand: s("card_brand") };
}

/** The end a running trial has under a duration (D1) — the same MAX as the database, for previews and checks. */
export function trialEndFor(row: { started_at: string; consented_charge_at: string; min_end_at?: string | null }, durationDays: number): Date {
  return effectiveTrialEnd({ startedAt: row.started_at, durationDays, consentedAt: row.consented_charge_at, minEndAt: row.min_end_at ?? null });
}

/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
 *  PHASE 4C — the payment boundary (owner-only live pilot, owner-approved 2026-12-01)
 *  Card check: initialize (no plan code, card only, NGN) → ONE shared verification for the webhook and the return page →
 *  the atomic activation. No conversion charge and no Paystack subscription here (Phase 4D).
 * ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** Pilot / payment events in the admin audit log (config_audit_log, surface pro_trial_pilot). No credentials. */
async function auditTrial(actorId: string | null, action: string, after: Record<string, unknown>): Promise<void> {
  try {
    await createAdminClient().from("config_audit_log").insert({ actor_id: actorId, surface: "pro_trial_pilot", target_id: String(after.reference ?? after.trialId ?? "pro_trial").slice(0, 120), action, before: null, after });
  } catch {
    /* the audit row never blocks a payment */
  }
}

export type TrialVerifyOutcome =
  | "active" // activated now, or already active (a reload, a duplicate webhook)
  | "pending" // Paystack has not finished it (or never saw it): nothing changed
  | "failed" // the payment failed: attempt closed, eligibility kept
  | "abandoned" // the member left Paystack's page: attempt closed, eligibility kept
  | "not_reusable" // paid, but the card cannot be charged again: no trial, eligibility kept, the fee is kept (D5)
  | "refused" // paid, but the trial could not start (already used, another plan, a mismatch): no Pro
  | "forbidden" // the reference belongs to another account
  | "unknown" // not one of our trial references
  | "unavailable" // the Paystack key for this mode is missing or of the wrong kind
  | "retry"; // Paystack or the database could not be reached — ask again, nothing was charged twice

export interface TrialVerifyResult {
  outcome: TrialVerifyOutcome;
  reason?: string;
  endsAt?: string;
}

const CONSUMED = new Set(["active", "cancelled", "converting", "converted", "conversion_failed", "action_required", "expired"]);

/**
 * 🔴 THE ONE VERIFICATION — the webhook (sessionUserId null) and the return page (the signed-in member) both call this.
 * Asks Paystack about OUR reference with the server's key; trusts nothing the browser or the event body says. Pro is
 * granted only through activate_pro_trial (amount, currency, card, reusable, one trial per account, no other plan).
 */
export async function verifyAndActivateTrial(reference: string, sessionUserId: string | null): Promise<TrialVerifyResult> {
  if (!/^frenz_trial_[0-9a-f]{32}$/.test(reference)) return { outcome: "unknown" };
  const db = createAdminClient();
  const { data: rowData, error: rowError } = await db.from("pro_trials").select("id, user_id, status, ends_at, created_at").eq("reference", reference).maybeSingle();
  if (rowError) return { outcome: "retry" };
  const row = rowData as { id: string; user_id: string; status: string; ends_at: string | null; created_at: string } | null;
  if (!row) return { outcome: "unknown" };
  if (sessionUserId && row.user_id !== sessionUserId) return { outcome: "forbidden" };
  // a reload or a second delivery after activation: answered from our own row, no second Paystack read needed
  if (CONSUMED.has(row.status)) return { outcome: "active", endsAt: row.ends_at ?? undefined };
  if (row.status === "not_reusable") return { outcome: "not_reusable" };
  if (row.status === "refused") return { outcome: "refused" };
  if (row.status === "failed") return { outcome: "failed" };

  const key = await trialPaystackKey();
  if (!key.ok) return { outcome: "unavailable", reason: key.reason };
  const got = await fetchTrialTransaction(key.key, reference);
  if (!got.ok) {
    if (got.notFound) return { outcome: "pending", reason: "not_found" };
    return { outcome: "retry" };
  }
  const tx = got.tx;
  // facts that must match before ANY write — a mismatch never grants Pro
  if (tx.domain !== key.mode) return { outcome: "refused", reason: "wrong_environment" };
  if (tx.reference !== reference) return { outcome: "refused", reason: "reference_mismatch" };
  const meta = tx.metadata;
  if (meta.purpose !== PRO_TRIAL_PURPOSE || meta.user_id !== row.user_id || meta.trial_reference !== reference) {
    await auditTrial(row.user_id, "payment_metadata_mismatch", { reference, trialId: row.id });
    return { outcome: "refused", reason: "metadata_mismatch" };
  }
  if (tx.status === "failed") {
    await recordFailedTrialVerification(reference, "failed", "payment_failed");
    await auditTrial(row.user_id, "payment_failed", { reference, trialId: row.id });
    return { outcome: "failed" };
  }
  if (tx.status === "abandoned") {
    await recordFailedTrialVerification(reference, "abandoned", "abandoned");
    return { outcome: "abandoned" };
  }
  if (tx.status !== "success") return { outcome: "pending", reason: tx.status };

  const act = await activateVerifiedTrial(toVerifiedCharge(tx));
  if (act.ok) {
    await auditTrial(row.user_id, act.already ? "trial_already_active" : "trial_activated", { reference, trialId: act.trialId, endsAt: act.endsAt, amountMinor: tx.amount, currency: tx.currency, cardLast4: tx.authorization.last4 });
    if (!act.already) {
      // the card-check fee is a payment like any other: the admin "payment received" alert (lib/admin/funding-alerts.ts)
      const { queueFundingAlert } = await import("@/lib/admin/funding-alerts");
      await queueFundingAlert({ reference, userId: row.user_id, purpose: "pro_trial_fee", amountMinor: tx.amount, currency: tx.currency, provider: "paystack" });
    }
    return { outcome: "active", endsAt: act.endsAt };
  }
  await auditTrial(row.user_id, `payment_${act.reason}`, { reference, trialId: row.id, amountMinor: tx.amount, currency: tx.currency });
  if (act.reason === "unavailable") return { outcome: "retry" };
  if (act.reason === "not_reusable") return { outcome: "not_reusable" };
  return { outcome: "refused", reason: act.reason };
}

/** Paystack's verified facts → the activation input (the authorization code goes ONLY to the database). */
export function toVerifiedCharge(tx: PaystackTrialTransaction): VerifiedTrialCharge {
  return {
    reference: tx.reference,
    transactionId: tx.id,
    status: tx.status,
    amountMinor: tx.amount,
    currency: tx.currency,
    // a card authorization from a card payment only
    channel: tx.channel === "card" && (tx.authorization.channel ?? "card") === "card" ? "card" : tx.channel || "unknown",
    reusable: tx.authorization.reusable,
    customerCode: tx.customerCode,
    customerEmail: tx.customerEmail,
    authorizationCode: tx.authorization.code,
    cardLast4: tx.authorization.last4,
    cardBrand: tx.authorization.brand,
    cardCountry: tx.authorization.country,
    cardSignature: tx.authorization.signature,
  };
}

export type StartCheckout = { ok: true; url: string } | { ok: false; reason: string; status: number };

/**
 * POST /api/trial/start: an authenticated member asks to start the card check. Decided here, server-side: who (the
 * session's user id — never a body field), whether (pilot allowlist + eligibility + market + valid fee), how much (the
 * pinned configuration) and with which key (trialPaystackKey). The attempt row is written BEFORE Paystack is called; a
 * refused initialize closes it, an unknown outcome leaves it open (the 30-minute lock), so a retry never creates a
 * second checkout for the same member.
 */
export async function startTrialCheckout(user: { id: string; email: string | null }, market: string, origin: string): Promise<StartCheckout> {
  const config = await getProTrialConfig();
  const access = trialAccessFor(user.id, config);
  if (!access) return { ok: false, reason: "not_available", status: 403 };
  if (!user.email) return { ok: false, reason: "email_required", status: 400 };
  const key = await trialPaystackKey();
  if (!key.ok) return { ok: false, reason: "payments_unavailable", status: 503 };

  let attempt = await startTrialAttempt(user.id, market);
  if (!attempt.ok && attempt.reason === "open_attempt" && attempt.reference) {
    // an open attempt: never a second checkout until we know what became of the first
    const prior = await verifyAndActivateTrial(attempt.reference, user.id);
    if (prior.outcome === "active") return { ok: false, reason: "already_active", status: 409 };
    if (prior.outcome === "pending" && prior.reason === "not_found") {
      // Paystack never created it (an initialize that failed silently): close it, then start once more
      await createAdminClient().from("pro_trials").update({ status: "abandoned", failure_reason: "never_created", updated_at: new Date().toISOString() }).eq("reference", attempt.reference).eq("status", "initiated");
      attempt = await startTrialAttempt(user.id, market);
    } else if (prior.outcome === "abandoned" || prior.outcome === "failed") {
      attempt = await startTrialAttempt(user.id, market);
    }
  }
  if (!attempt.ok) {
    const status = attempt.reason === "open_attempt" ? 409 : attempt.reason === "unavailable" ? 503 : 403;
    return { ok: false, reason: attempt.reason, status };
  }
  await auditTrial(user.id, "attempt_started", { reference: attempt.reference, access, mode: key.mode, amountMinor: attempt.fee.amountMinor, currency: attempt.fee.currency });
  const init = await initializeTrialCharge(key.key, { email: user.email, amountKobo: attempt.fee.amountMinor, reference: attempt.reference, callbackUrl: `${origin}/account/plan`, userId: user.id });
  if (init.ok) return { ok: true, url: init.url };
  if (init.definite) {
    await createAdminClient().from("pro_trials").update({ status: "failed", failure_reason: "init_refused", updated_at: new Date().toISOString() }).eq("reference", attempt.reference).eq("status", "initiated");
    return { ok: false, reason: "provider_refused", status: 502 };
  }
  // unknown: the attempt stays open — the next try verifies this reference first, never charges twice
  return { ok: false, reason: "provider_unknown", status: 503 };
}

/* ── the offer and the member's status (amount, currency, interval read from the EXISTING Pro plan) ── */

const PAYSTACK_INTERVALS: Record<string, BillingInterval> = { daily: "daily", weekly: "weekly", monthly: "monthly", quarterly: "quarterly", biannually: "biannually", annually: "annually" };
let planCache: { at: number; mode: string; value: { subscription: TrialMoney; interval: BillingInterval } | null } | null = null;

/** The existing Pro plan's own price and interval, read (never changed) with this mode's key. Cached 10 minutes. */
export async function trialProPlan(): Promise<{ subscription: TrialMoney; interval: BillingInterval } | null> {
  const key = await trialPaystackKey();
  if (!key.ok) return null;
  if (planCache && planCache.mode === key.mode && Date.now() - planCache.at < 600_000) return planCache.value;
  const code = key.mode === "test" ? (process.env.PRO_TRIAL_TEST_PLAN_CODE ?? "").trim() : (await getPaystackConfig()).planPro;
  const plan = code ? await readTrialPlan(key.key, code) : null;
  const interval = plan ? PAYSTACK_INTERVALS[plan.interval] : undefined;
  const value = plan && interval ? { subscription: { amountMinor: plan.amountMinor, currency: plan.currency }, interval } : null;
  planCache = { at: Date.now(), mode: key.mode, value };
  return value;
}

/** What THIS member may start — null for everybody outside the pilot allowlist (and for anyone not eligible). */
export async function getTrialOfferFor(userId: string, market: string): Promise<ProTrialOffer | null> {
  const e = await checkTrialEligibility(userId, market);
  if (!e.eligible) return null;
  const plan = await trialProPlan();
  if (!plan) return null;
  return { planName: "Pro", durationDays: e.config.durationDays, fee: e.fee, feeShown: e.feeShown, subscription: plan.subscription, interval: plan.interval };
}

/**
 * The offer a GUEST sees (owner 2026-12-01: "anonymous should see the claim free trial everywhere"). The same terms a
 * member would get — the trial is on and this is a trial country (the DEVICE's location, so a VPN cannot change it) —
 * without the personal checks, which need an account: a guest who taps it signs up first, and the start route then
 * checks everything (one trial per account, no current plan) before any payment.
 */
export async function getGuestTrialOffer(market: string): Promise<ProTrialOffer | null> {
  const config = await getProTrialConfig();
  if (!config.enabled) return null;
  if (!market || !(await trialMarkets(config)).includes(isoCountry(market))) return null;
  const fee = validateTrialFee(config);
  if (!fee.ok) return null;
  const plan = await trialProPlan();
  if (!plan) return null;
  return { planName: "Pro", durationDays: config.durationDays, fee: fee.fee, feeShown: fee.feeShown, subscription: plan.subscription, interval: plan.interval };
}

const STATE: Record<string, ProTrialState | undefined> = { active: "active", converting: "active", cancelled: "cancelled", expired: "expired", converted: "converted", conversion_failed: "payment_failed", action_required: "payment_failed" };

/** The member's trial for Account → Plan. No query at all while neither the trial nor the pilot is switched on. */
export async function getTrialStatusFor(userId: string): Promise<ProTrialStatus | null> {
  const config = await getProTrialConfig();
  if (!config.enabled && !config.pilot.enabled) return null;
  const r = await getTrialRecordForMember(userId);
  const state = r ? STATE[r.status] : undefined;
  if (!r || !state || !r.startedAt || !r.endsAt) return null;
  const plan = await trialProPlan();
  if (!plan) return null;
  return { state, planName: "Pro", startedAt: r.startedAt, endsAt: r.endsAt, subscription: plan.subscription, interval: plan.interval, nextChargeAt: state === "active" ? r.endsAt : null };
}

/* ── admin statistics (service role, bounded) ── */

export interface TrialStats {
  attempts: number;
  byStatus: Record<string, number>;
  activated: number;
  suspiciousAlerts: number;
}

export async function getTrialStats(): Promise<TrialStats | null> {
  const db = createAdminClient();
  const byStatus: Record<string, number> = {};
  let attempts = 0;
  // one column, paged, capped — the table holds one small row per attempt
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await db.from("pro_trials").select("status").order("created_at", { ascending: true }).range(from, from + 999);
    if (error) return null;
    for (const r of (data ?? []) as { status: string }[]) {
      byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
      attempts++;
    }
    if ((data ?? []).length < 1000) break;
  }
  const { count } = await db.from("admin_alerts").select("key", { count: "exact", head: true }).eq("kind", "pro_trial_suspicious");
  const activated = [...CONSUMED].reduce((n, s) => n + (byStatus[s] ?? 0), 0);
  return { attempts, byStatus, activated, suspiciousAlerts: count ?? 0 };
}
