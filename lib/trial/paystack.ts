import "server-only";

import { getPaystackConfig } from "@/lib/paystack/config";

/**
 * The Pro free trial's OWN Paystack calls (Phase 4C, owner-approved 2026-12-01). Deliberately separate from
 * lib/paystack/paystack.ts so no trial call can ever carry a plan code or reach the site-plan helpers.
 *
 * ── Which Paystack environment ───────────────────────────────────────────────────────────────────────────────────
 *   PRO_TRIAL_PAYSTACK_MODE=test  → ONLY env PAYSTACK_TEST_SECRET_KEY, and only if it starts sk_test_. Never a fallback
 *                                   to the live key: a missing test key stops the payment.
 *   otherwise (live)              → the configured Paystack secret, and only if it starts sk_live_. Used only by the
 *                                   owner-only pilot (the global switch is locked off — lib/trial/config-rules.ts).
 * Every verification also checks Paystack's own `domain` ("test" | "live") against the mode, so a test transaction can
 * never activate anything on live and the other way round.
 *
 * Every charge: card only, NGN, our reference, NO plan code, metadata purpose frenz_pro_trial.
 * 🔒 Nothing here logs a key, an authorization code or card data.
 */
export const PRO_TRIAL_PURPOSE = "frenz_pro_trial";
const BASE = "https://api.paystack.co";

export type TrialPaystackMode = "test" | "live";
export function trialPaystackMode(env: Record<string, string | undefined> = process.env): TrialPaystackMode {
  return env.PRO_TRIAL_PAYSTACK_MODE?.trim().toLowerCase() === "test" ? "test" : "live";
}

export type TrialKey = { ok: true; mode: TrialPaystackMode; key: string } | { ok: false; mode: TrialPaystackMode; reason: "missing_test_key" | "not_a_test_key" | "missing_live_key" | "not_a_live_key" };

/** The secret key for the trial's calls in this mode — refused, never substituted, when it is the wrong kind. */
export async function trialPaystackKey(env: Record<string, string | undefined> = process.env): Promise<TrialKey> {
  const mode = trialPaystackMode(env);
  if (mode === "test") {
    const k = env.PAYSTACK_TEST_SECRET_KEY?.trim() ?? "";
    if (!k) return { ok: false, mode, reason: "missing_test_key" };
    if (!k.startsWith("sk_test_")) return { ok: false, mode, reason: "not_a_test_key" };
    return { ok: true, mode, key: k };
  }
  const k = (await getPaystackConfig()).secretKey;
  if (!k) return { ok: false, mode, reason: "missing_live_key" };
  if (!k.startsWith("sk_live_")) return { ok: false, mode, reason: "not_a_live_key" };
  return { ok: true, mode, key: k };
}

async function call(key: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<{ http: number; json: Record<string, unknown> | null }> {
  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return { http: res.status, json };
}

/** The exact body the trial initializes with (exported so tests pin it: no plan, card only, NGN). */
export function trialInitializeBody(o: { email: string; amountKobo: number; reference: string; callbackUrl: string; userId: string }): Record<string, unknown> {
  return {
    email: o.email,
    amount: o.amountKobo,
    currency: "NGN",
    reference: o.reference,
    callback_url: o.callbackUrl,
    channels: ["card"],
    metadata: { purpose: PRO_TRIAL_PURPOSE, user_id: o.userId, trial_reference: o.reference },
  };
}

export type InitializeTrial = { ok: true; url: string } | { ok: false; definite: boolean };

/** Start the card-check charge. `definite` = Paystack refused (4xx): nothing was created. Anything else is UNKNOWN. */
export async function initializeTrialCharge(key: string, o: Parameters<typeof trialInitializeBody>[0]): Promise<InitializeTrial> {
  try {
    const { http, json } = await call(key, "/transaction/initialize", { method: "POST", body: trialInitializeBody(o) });
    const url = (json?.data as { authorization_url?: unknown } | undefined)?.authorization_url;
    if (http >= 200 && http < 300 && json?.status === true && typeof url === "string" && url.startsWith("https://")) return { ok: true, url };
    return { ok: false, definite: http >= 400 && http < 500 };
  } catch {
    return { ok: false, definite: false };
  }
}

/** A transaction as Paystack reports it to our server (GET /transaction/verify/:reference). */
export interface PaystackTrialTransaction {
  id: number;
  domain: string;
  status: string;
  reference: string;
  amount: number;
  currency: string;
  channel: string;
  metadata: Record<string, unknown>;
  customerCode: string | null;
  customerEmail: string | null;
  authorization: { code: string | null; reusable: boolean; last4: string | null; brand: string | null; country: string | null; signature: string | null; channel: string | null };
}

export type FetchTrialTransaction = { ok: true; tx: PaystackTrialTransaction } | { ok: false; notFound: boolean };

function parseMetadata(m: unknown): Record<string, unknown> {
  if (m && typeof m === "object" && !Array.isArray(m)) return m as Record<string, unknown>;
  if (typeof m === "string") {
    try {
      const v = JSON.parse(m);
      return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return {};
}

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/** Shape Paystack's verify body (exported for tests). */
export function readTrialTransaction(data: Record<string, unknown>): PaystackTrialTransaction {
  const a = (data.authorization ?? {}) as Record<string, unknown>;
  const c = (data.customer ?? {}) as Record<string, unknown>;
  return {
    id: Number(data.id),
    domain: String(data.domain ?? ""),
    status: String(data.status ?? ""),
    reference: String(data.reference ?? ""),
    amount: Number(data.amount),
    currency: String(data.currency ?? "").toUpperCase(),
    channel: String(data.channel ?? ""),
    metadata: parseMetadata(data.metadata),
    customerCode: str(c.customer_code),
    customerEmail: str(c.email),
    authorization: { code: str(a.authorization_code), reusable: a.reusable === true, last4: str(a.last4), brand: str(a.brand) ?? str(a.card_type), country: str(a.country_code), signature: str(a.signature), channel: str(a.channel) },
  };
}

export async function fetchTrialTransaction(key: string, reference: string): Promise<FetchTrialTransaction> {
  try {
    const { http, json } = await call(key, `/transaction/verify/${encodeURIComponent(reference)}`);
    if (http >= 200 && http < 300 && json?.status === true && json.data && typeof json.data === "object") return { ok: true, tx: readTrialTransaction(json.data as Record<string, unknown>) };
    // Paystack answers 400 / 404 "Transaction reference not found" for a reference it never created
    const notFound = (http === 400 || http === 404) && /not found/i.test(String(json?.message ?? ""));
    return { ok: false, notFound };
  } catch {
    return { ok: false, notFound: false };
  }
}

/** The Pro plan's own price and interval (read only) — for the offer and the status card. Never changes the plan. */
export async function readTrialPlan(key: string, planCode: string): Promise<{ amountMinor: number; currency: string; interval: string } | null> {
  try {
    const { http, json } = await call(key, `/plan/${encodeURIComponent(planCode)}`);
    const d = json?.data as { amount?: unknown; currency?: unknown; interval?: unknown; is_deleted?: unknown; is_archived?: unknown } | undefined;
    if (http < 200 || http >= 300 || !d || d.is_deleted || d.is_archived) return null;
    const amount = Number(d.amount);
    return Number.isInteger(amount) && amount > 0 && typeof d.currency === "string" && typeof d.interval === "string" ? { amountMinor: amount, currency: d.currency.toUpperCase(), interval: d.interval } : null;
  } catch {
    return null;
  }
}
