import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { getBachsConfig, type BachsConfig } from "@/lib/bachs/config";
import type { ChargeStatus, VerifiedCharge } from "@/lib/payments/charge";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  BACHS — hosted checkouts for members in Africa (owner 2026-12-11)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * From docs.bachs.io (read 2026-12-11):
 *   create   POST /v1/checkout-sessions { pricing { currency, amount "75000.00" }, payment_method_types, customer { email },
 *            reference (ours, unique), metadata, success_url, cancel_url, expires_in_minutes }
 *            → { checkout_id "chk_…", checkout_url, status "open" }
 *            NGN pricing = the member pays naira only. USD = a dollar card checkout.
 *   read     GET /v1/checkout-sessions/{checkout_id} — by Bachs's id ONLY (no lookup by our reference), so every id is
 *            kept in bachs_checkouts (0349) the moment it is created.
 *   webhook  X-Bachs-Signature-V2: "t={unix},v1={hex}", v1 = HMAC-SHA256(secret, "{t}.{raw body}"), 300 s tolerance.
 *            collection.succeeded data { checkout_id, reference, status SUCCEEDED|ACCEPTED|OVERPAID, amount "75000.00",
 *            currency, customer { email } } — the source of truth for fulfilment.
 * Money is a decimal string at two places. Amounts here are integer minor units, converted exactly both ways.
 *
 * 🔴 A paid session does not say SUCCEEDED in `status` (seen live 2026-10-09): it says "completed", with payment_status /
 * charge.status "succeeded". Paid = any of them says succeeded, or the session is completed.
 */

const TIMEOUT_MS = 15_000;
export const BACHS_SIGNATURE_TOLERANCE_S = 300;
const REFERENCE_RE = /^[A-Za-z0-9_-]{8,128}$/;

export class BachsHttpError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
    this.name = "BachsHttpError";
  }
}
export class BachsLocalRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BachsLocalRefusal";
  }
}

/** A refusal we are sure of (nothing was created): a local refusal, or a 4xx other than in-progress / rate / timeout. */
export function bachsFailureIsDefinite(e: unknown): boolean {
  if (e instanceof BachsLocalRefusal) return true;
  return e instanceof BachsHttpError && e.httpStatus >= 400 && e.httpStatus < 500 && ![408, 409, 429].includes(e.httpStatus);
}

/** Integer minor units → "75000.00". */
export function bachsDecimal(minor: number): string {
  if (!Number.isInteger(minor) || minor <= 0) throw new BachsLocalRefusal("amount must be a positive whole number of minor units");
  return `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, "0")}`;
}

/** "75000.00" / 75000 → 7500000, exactly; null when it is not a plain decimal with at most two places. */
export function bachsMinor(v: unknown): number | null {
  const text = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : typeof v === "string" ? v.trim() : "";
  const m = /^(\d{1,13})(?:\.(\d{1,2})0*)?$/.exec(text);
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : null;
}

type Fetch = typeof fetch;
interface Deps {
  cfg?: BachsConfig;
  fetch?: Fetch;
}

async function request<T>(path: string, init: { method: "GET" | "POST"; body?: unknown; idempotencyKey?: string }, deps: Deps = {}): Promise<T> {
  const cfg = deps.cfg ?? getBachsConfig();
  if (!cfg.secretKey) throw new BachsLocalRefusal("Bachs is not configured");
  const res = await (deps.fetch ?? fetch)(`${cfg.apiBase}${path}`, {
    method: init.method,
    headers: {
      Authorization: `Bearer ${cfg.secretKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(init.idempotencyKey ? { "Idempotency-Key": init.idempotencyKey } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    let message = `Bachs ${path} failed`;
    try {
      const j = JSON.parse(text) as { message?: unknown; error?: { message?: unknown; code?: unknown } };
      const m = j.error?.message ?? j.message ?? j.error?.code;
      if (typeof m === "string") message = m.slice(0, 200);
    } catch {
      /* not JSON: keep the plain line */
    }
    throw new BachsHttpError(message, res.status);
  }
  // a non-JSON success (an edge page) throws SyntaxError here: unknown, by design
  return (text ? JSON.parse(text) : {}) as T;
}

/* ─────────────────────────────── checkout ─────────────────────────────── */

export interface BachsCheckoutInput {
  reference: string;
  /** What the checkout charges: NGN (Nigeria) or USD (the rest of Africa), in minor units — the pair the attempt pins. */
  charge: { currency: string; amountMinor: number };
  email: string;
  successUrl: string;
  cancelUrl: string;
  narration: string;
  /** At most 20 keys. Informational only — settlement never reads it. */
  metadata?: Record<string, string>;
}

/** The ways a member can pay a charge in `currency` (docs: payment-method-support corridors). */
export function bachsMethods(currency: string): string[] {
  return currency.toUpperCase() === "NGN" ? ["NGN_CARD", "NGN_BANK_TRANSFER"] : ["USD_CARD"];
}

/** How the member can pay, in words for the payment sheet. */
export function bachsMethodsLabel(currency: string): string {
  return currency.toUpperCase() === "NGN" ? "Card or bank transfer" : "Card";
}

/** Keep the checkout's id against our reference: Bachs can only be asked about it by its id (0349). */
async function rememberCheckout(reference: string, checkoutId: string): Promise<void> {
  const { error } = await createAdminClient().from("bachs_checkouts").upsert({ reference, checkout_id: checkoutId }, { onConflict: "reference" });
  if (error) console.error("[bachs] checkout id not stored", { reference, code: error.code });
}

/** Opens a hosted Bachs checkout for exactly `charge` and returns its link. Throws; classify with bachsFailureIsDefinite. */
export async function createBachsCheckout(input: BachsCheckoutInput, deps: Deps = {}): Promise<{ url: string; checkoutId: string; paymentCurrency: string }> {
  if (!REFERENCE_RE.test(input.reference)) throw new BachsLocalRefusal("bad reference");
  const currency = input.charge.currency.toUpperCase();
  if (currency !== "NGN" && currency !== "USD") throw new BachsLocalRefusal(`unsupported currency ${currency}`);
  const metadata = Object.fromEntries(Object.entries({ narration: input.narration.slice(0, 80), ...(input.metadata ?? {}) }).slice(0, 20));
  const out = await request<{ checkout_id?: unknown; checkout_url?: unknown }>(
    "/v1/checkout-sessions",
    {
      method: "POST",
      // our reference doubles as the idempotency key: a retried create can never open a second checkout
      idempotencyKey: input.reference,
      body: {
        pricing: { currency, amount: bachsDecimal(input.charge.amountMinor) },
        payment_method_types: bachsMethods(currency),
        customer: { email: input.email },
        reference: input.reference,
        metadata,
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        expires_in_minutes: 60,
      },
    },
    deps,
  );
  const url = out.checkout_url;
  const checkoutId = out.checkout_id;
  if (typeof url !== "string" || !/^https:\/\//.test(url) || typeof checkoutId !== "string" || !checkoutId) throw new BachsHttpError("checkout answered without a link", 502);
  await rememberCheckout(input.reference, checkoutId);
  return { url, checkoutId, paymentCurrency: currency };
}

/* ─────────────────────────────── verify ─────────────────────────────── */

const isPaid = (s: unknown) => typeof s === "string" && /^(succeeded|accepted|overpaid|paid)$/i.test(s.trim());

function mapStatus(raw: Record<string, unknown>): ChargeStatus {
  const charge = raw.charge && typeof raw.charge === "object" ? (raw.charge as Record<string, unknown>) : null;
  if ([raw.payment_status, charge?.status, raw.status].some(isPaid) || String(raw.status ?? "").toLowerCase() === "completed") return "success";
  const s = String(raw.status ?? "").toLowerCase();
  if (s === "expired" || s === "cancelled" || s === "canceled") return "abandoned";
  if (s === "failed") return "failed";
  return "pending";
}

/** A checkout session (or a webhook's data) as one VerifiedCharge. The amount is what was CHARGED, never a guess. */
export function toBachsCharge(raw: Record<string, unknown>, reference: string | null): VerifiedCharge {
  const charge = raw.charge && typeof raw.charge === "object" ? (raw.charge as Record<string, unknown>) : null;
  const pricing = raw.pricing && typeof raw.pricing === "object" ? (raw.pricing as Record<string, unknown>) : null;
  const amountRaw = charge?.amount ?? raw.amount ?? pricing?.amount;
  const currencyRaw = charge?.currency ?? raw.currency ?? pricing?.currency;
  const customer = raw.customer && typeof raw.customer === "object" ? (raw.customer as Record<string, unknown>) : null;
  const method = raw.payment_method_details && typeof raw.payment_method_details === "object" ? (raw.payment_method_details as Record<string, unknown>) : null;
  return {
    provider: "bachs",
    reference: typeof raw.reference === "string" ? raw.reference : reference,
    externalId: typeof raw.charge_id === "string" ? raw.charge_id : typeof charge?.id === "string" ? charge.id : typeof raw.checkout_id === "string" ? raw.checkout_id : null,
    status: mapStatus(raw),
    amountMinor: bachsMinor(amountRaw),
    currency: typeof currencyRaw === "string" ? currencyRaw.toUpperCase() : null,
    channel: typeof method?.type === "string" ? method.type : null,
    paidAt: typeof raw.completed_at === "string" ? raw.completed_at : typeof raw.created_at === "string" ? raw.created_at : null,
    reason: typeof raw.reason === "string" ? raw.reason.slice(0, 120) : null,
    customerEmail: typeof customer?.email === "string" ? customer.email.trim().toLowerCase() : null,
  };
}

const notFound = (reference: string): VerifiedCharge => ({ provider: "bachs", reference, externalId: null, status: "not_found", amountMinor: null, currency: null, channel: null, paidAt: null, reason: null });

/** Verify by OUR reference — the return page, the sweeps. Looks the checkout id up (0349), then asks Bachs. */
export async function verifyBachsByReference(reference: string, deps: Deps = {}): Promise<VerifiedCharge> {
  if (!REFERENCE_RE.test(reference)) throw new BachsLocalRefusal("bad reference");
  const { data, error } = await createAdminClient().from("bachs_checkouts").select("checkout_id").eq("reference", reference).maybeSingle();
  if (error) throw new Error(`bachs_checkouts read failed (${error.code})`);
  const checkoutId = (data as { checkout_id?: string } | null)?.checkout_id;
  if (!checkoutId) return notFound(reference);
  try {
    const raw = await request<Record<string, unknown>>(`/v1/checkout-sessions/${encodeURIComponent(checkoutId)}`, { method: "GET" }, deps);
    const out = toBachsCharge(raw, reference);
    // the session must be OURS: Bachs echoes our reference
    if (out.reference && out.reference !== reference) return notFound(reference);
    return out;
  } catch (e) {
    if (e instanceof BachsHttpError && e.httpStatus === 404) return notFound(reference);
    throw e;
  }
}

/* ─────────────────────────────── webhooks ─────────────────────────────── */

/**
 * `X-Bachs-Signature-V2: t=…,v1=…[,v1=…]`: HMAC-SHA256 of "{t}.{raw body}" with the endpoint secret, constant time,
 * refused outside the tolerance (a replay). Any v1 matching passes (two are sent during a secret rotation).
 */
export function verifyBachsSignature(rawBody: string, header: string | null, secret: string, nowMs: number = Date.now()): boolean {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.trim());
  const t = parts.find((p) => p.startsWith("t="))?.slice(2);
  const sigs = parts.filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!t || !/^\d+$/.test(t) || sigs.length === 0) return false;
  if (Math.abs(nowMs / 1000 - Number(t)) > BACHS_SIGNATURE_TOLERANCE_S) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest();
  return sigs.some((s) => {
    if (!/^[0-9a-f]+$/i.test(s)) return false;
    const got = Buffer.from(s, "hex");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}
