"use client";

import type { AiPlansPublic } from "@/lib/ai/credits/config";

/**
 * The browser's reads of the AI plan and its allowance (0167). Display
 * only: every figure comes from the server and every decision that spends
 * is /start's. `no-store` on the request too — a poll answered from the
 * HTTP cache once showed a finished job as running (the 2026-09-14 lesson).
 */

export interface AiCreditEntitlementView {
  plan: "ai_pro" | "ai_max" | null;
  planLabel: string | null;
  dailyLimit: number;
  weeklyLimit: number;
  usedToday: number;
  usedThisWeek: number;
  remainingToday: number;
  remainingThisWeek: number;
  dayResetsAt: string;
  weekResetsAt: string;
  timezone: string;
  subscription: { plan: "ai_pro" | "ai_max"; status: string; active: boolean; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; manageable: boolean; provider?: "paystack" | "credits" | "flutterwave" | "wallet" } | null;
}

export interface AiCreditLedgerView {
  id: number;
  jobId: string;
  feature: string;
  plan: "ai_pro" | "ai_max";
  reserved: number;
  consumed: number;
  refunded: number;
  status: "reserved" | "settled" | "released";
  dayKey: string;
  weekKey: string;
  at: string;
  updatedAt: string;
}

export interface AiCreditsAnswer {
  plans: AiPlansPublic;
  entitlement: AiCreditEntitlementView;
  ledger: AiCreditLedgerView[];
}

type Result<T> = ({ ok: true } & T) | { ok: false; code: string; error: string };

async function request<T>(input: RequestInfo, init?: RequestInit): Promise<Result<T>> {
  let res: Response;
  try {
    res = await fetch(input, { cache: "no-store", ...init });
  } catch {
    return { ok: false, code: "NETWORK", error: "You appear to be offline. Try again in a moment." };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* handled below */
  }
  if (!res.ok) {
    const b = (body ?? {}) as { code?: string; error?: string };
    return { ok: false, code: b.code ?? "INTERNAL_ERROR", error: b.error ?? "Something went wrong. Try again in a moment." };
  }
  return { ok: true, ...((body ?? {}) as T) };
}

export function getAiCredits(opts?: { ledger?: number }): Promise<Result<AiCreditsAnswer>> {
  const q = opts?.ledger ? `?ledger=${Math.max(1, Math.min(100, Math.floor(opts.ledger)))}` : "";
  return request<AiCreditsAnswer>(`/api/ai/credits${q}`);
}

/** Begin an AI plan checkout: the server answers Paystack's hosted page; the browser navigates there. */
/** billing (2026-10-24, Nigeria): the pressed button — "renew" (card, monthly) or "once" (one naira month). Never a price. */
export function beginAiPlanCheckout(plan: "ai_pro" | "ai_max", returnTo: string, provider?: "flutterwave" | "paystack" | null, billing?: "renew" | "once"): Promise<Result<{ url: string }>> {
  return request<{ url: string }>("/api/ai/subscriptions/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ plan, returnTo, ...(provider ? { provider } : {}), ...(billing ? { billing } : {}) }) });
}

/** 0192: one period of an AI plan paid with wallet credits — the server prices it and debits atomically. */
export function buyAiPlanWithCredits(plan: "ai_pro" | "ai_max"): Promise<Result<{ plan: "ai_pro" | "ai_max"; planLabel: string; credits: number; periodEnd: string }>> {
  return request("/api/ai/subscriptions/credits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ plan }) });
}

/** Back from Paystack: the server reads the charge by its reference and activates the plan only if it is genuine. */
export function verifyAiPlanReturn(reference: string): Promise<Result<{ activated: boolean; plan?: "ai_pro" | "ai_max"; planLabel?: string; status?: string; reason?: string | null; dailyLimit?: number; weeklyLimit?: number }>> {
  return request(`/api/ai/subscriptions/verify?reference=${encodeURIComponent(reference)}`);
}

/**
 * Manage the member's AI plan: Paystack answers with its hosted page (url); a Flutterwave plan answers
 * { confirmCancel } first, then — called again with confirm=true — cancels at Flutterwave ({ cancelled }).
 */
export function openAiPlanManage(confirm = false): Promise<Result<{ url?: string; confirmCancel?: boolean; cancelled?: boolean; periodEnd?: string | null }>> {
  return request("/api/ai/subscriptions/manage", { method: "POST", ...(confirm ? { headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "cancel" }) } : {}) });
}

/**
 * The return from an AI PLAN checkout, taken once (and removed from the URL).
 *
 * 🔴 2026-10-07: only when `ai_plan` is in the address — every plan checkout
 * puts it there (the Paystack callback). This used to claim
 * ANY `?reference=`, so on the credits page — the return target of every
 * wallet top-up — a deposit's reference was taken as a plan return, checked by
 * the plan route (which refuses a top-up), and the top-up verify never ran: a
 * paid deposit waited for the webhook alone and a cancelled one stayed
 * "pending" forever with no notice (@chris, four in a day). A wallet top-up's
 * reference is left for `takeTopupReturnReference`.
 */
export function takeAiPlanReturn(): { plan: string | null; reference: string | null } | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const plan = params.get("ai_plan");
  // Paystack appends reference/trxref; Flutterwave appends tx_ref (+ status, transaction_id — never trusted, only removed)
  const reference = params.get("reference") ?? params.get("trxref") ?? params.get("tx_ref");
  if (!plan) return null;
  for (const k of ["ai_plan", "reference", "trxref", "tx_ref", "transaction_id", "status"]) params.delete(k);
  const rest = params.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
  return { plan, reference };
}
