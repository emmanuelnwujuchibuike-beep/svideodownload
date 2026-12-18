import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { marketRate } from "@/lib/ai/character-replace/fx-rate-server";
import { bachsMinor } from "@/lib/bachs/amounts";
import { getBachsConfig, type BachsConfig } from "@/lib/bachs/config";
import type { ChargeStatus, VerifiedCharge } from "@/lib/payments/charge";
import { bachsReferencePurpose } from "@/lib/payments/references";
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

export { bachsMinor };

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
    // the status and the start of Bachs's own answer, so a refusal says WHY in the logs (2026-12-14: the card-only
    // USD checkout was refused and the log said only "failed")
    let message = `Bachs ${path} failed (${res.status})${text ? `: ${text.replace(/\s+/g, " ").slice(0, 300)}` : ""}`;
    try {
      const j = JSON.parse(text) as { message?: unknown; error?: { message?: unknown; code?: unknown } };
      const m = j.error?.message ?? j.message ?? j.error?.code;
      if (typeof m === "string") message = `${m.slice(0, 200)} (${res.status})`;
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
  /** What the checkout charges — naira for Nigeria (settles to the naira balance), dollars elsewhere — the pair the attempt pins. */
  charge: { currency: string; amountMinor: number; /** only these ways to pay (the sheet's "Pay by card in USD"); none = every way Bachs offers */ methods?: readonly string[] };
  email: string;
  successUrl: string;
  cancelUrl: string;
  narration: string;
  /** At most 20 keys. Informational only — settlement never reads it. */
  metadata?: Record<string, string>;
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
        ...(input.charge.methods?.length ? { payment_method_types: [...input.charge.methods] } : {}),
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
  // a checkout session reports the price WE set (USD) under pricing — matched exactly against the attempt; the charge
  // itself may be in the member's own currency (Bachs converted it), so pricing comes first
  const amountRaw = pricing?.amount ?? charge?.amount ?? raw.amount;
  const currencyRaw = pricing?.currency ?? charge?.currency ?? raw.currency;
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

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  A DOLLAR CHECKOUT PAID IN ANOTHER CURRENCY (live incident 2026-12-13)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * A Pro month priced at $1.40 (a USD checkout: the member was not placed in Nigeria) was paid on Bachs's page in NAIRA —
 * Bachs converts a dollar checkout for the payer — and Bachs reported what it COLLECTED: ₦2,146.37. The exact match
 * (chargeMatches: currency first) held it as "bachs currency" and the member stayed on Free.
 *
 * So: when our attempt row pinned a USD price and the verified Bachs payment is in another currency, the payment is
 * taken as that exact USD price ONLY when it is worth at least 95 % of it at the market rate (marketRate — the same
 * rate service the naira checkouts use; the 5 % absorbs Bachs's own rate and the hour between). Less is left as it was
 * (a mismatch, for a person). No rate known → left as it was. The row's figures come from OUR database, never from Bachs.
 * The paid currency and amount are kept on the charge's `reason` for the ledger.
 */
export async function acceptConvertedBachsCharge(charge: VerifiedCharge): Promise<VerifiedCharge> {
  const cur = (charge.currency ?? "").toUpperCase();
  if (charge.provider !== "bachs" || charge.status !== "success" || !charge.reference || !cur || cur === "USD") return charge;
  if (typeof charge.amountMinor !== "number" || !Number.isSafeInteger(charge.amountMinor) || charge.amountMinor <= 0) return charge;
  // the price WE pinned before the checkout, from the purchase's own table (never from Bachs)
  const purpose = bachsReferencePurpose(charge.reference);
  if (!purpose) return charge;
  const [table, curCol, minorCol] =
    purpose === "sub_purchase" ? ["sub_purchases", "charged_currency", "charged_minor"] : purpose === "verification" ? ["verification_purchases", "charged_currency", "charged_minor"] : ["ai_topup_attempts", "provider_currency", "provider_amount"];
  const { data, error } = await createAdminClient().from(table).select(`${curCol}, ${minorCol}`).eq("reference", charge.reference).maybeSingle();
  if (error) throw new Error(`purchase read failed (${error.code})`);
  const row = data as Record<string, unknown> | null;
  const pinnedCurrency = String(row?.[curCol] ?? "").toUpperCase();
  const usdCents = Number(row?.[minorCol]);
  if (!row || pinnedCurrency !== "USD" || !Number.isSafeInteger(usdCents) || usdCents <= 0) return charge;
  const rate = await marketRate(cur).catch(() => null);
  const perUsd = rate?.rate.perUsd;
  if (!perUsd || !Number.isFinite(perUsd) || perUsd <= 0) return charge;
  // minor units of `cur` per US cent = perUsd (₦1,386 per $1 → 1,386 kobo per cent)
  const enough = Math.floor(usdCents * perUsd * 0.95);
  if (charge.amountMinor < enough) return charge;
  console.info("[bachs] a USD checkout paid in another currency — accepted at the market rate", { reference: charge.reference, paid: `${cur} ${charge.amountMinor}`, needed: enough, usdCents });
  return { ...charge, currency: "USD", amountMinor: usdCents, reason: `paid ${cur} ${charge.amountMinor} for USD ${usdCents} (market ${perUsd})`.slice(0, 120) };
}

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
    // a dollar checkout the member paid in their own currency (2026-12-13)
    return await acceptConvertedBachsCharge(out);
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

/* ─────────────────────────────── balances ─────────────────────────────── */

export interface BachsBalance {
  currency: string;
  availableMinor: number;
  pendingMinor: number;
  reserveMinor: number;
}

/**
 * GET /v1/balances (docs.bachs.io/guides/payouts/balances, read 2026-12-14; needs a key with balance:read):
 *   { account_id, balances: [{ currency, available_balance, pending_balance, reserve_balance }], total_balance_usd,
 *     pending_settlements_by_day, reserve_releases_by_day, reserve_terms } — amounts are decimal strings.
 * NGN settles immediately, USD (card, crypto) 2 days after payment, most other African currencies after 1 day, at
 * 09:00 UTC. Only `available` can fund a payout. A figure that cannot be read exactly is refused, never guessed.
 */
export async function getBachsBalances(deps: Deps = {}): Promise<{ balances: BachsBalance[]; pendingSettlementsByDay: unknown }> {
  const raw = await request<{ balances?: unknown; pending_settlements_by_day?: unknown }>("/v1/balances", { method: "GET" }, deps);
  const list = Array.isArray(raw.balances) ? (raw.balances as Record<string, unknown>[]) : null;
  if (!list) throw new BachsHttpError("balances answered without a list", 502);
  const balances = list.map((b) => {
    const available = bachsMinor(b.available_balance);
    const pending = bachsMinor(b.pending_balance);
    const reserve = b.reserve_balance === undefined || b.reserve_balance === null ? 0 : bachsMinor(b.reserve_balance);
    if (typeof b.currency !== "string" || available === null || pending === null || reserve === null) throw new BachsHttpError("a balance could not be read exactly", 502);
    return { currency: b.currency.toUpperCase(), availableMinor: available, pendingMinor: pending, reserveMinor: reserve };
  });
  return { balances, pendingSettlementsByDay: raw.pending_settlements_by_day ?? null };
}

/* ─────────────────────────────── virtual account ─────────────────────────────── */

export interface BachsVirtualAccount {
  id: string;
  currency: string;
  accountNumber: string;
  accountName: string;
  bankName: string;
  bankCode: string | null;
  status: string;
}

function toVirtualAccount(raw: Record<string, unknown>): BachsVirtualAccount {
  const s = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string) : "");
  const out = { id: s("id"), currency: s("currency").toUpperCase(), accountNumber: s("account_number"), accountName: s("account_name"), bankName: s("bank_name"), bankCode: s("bank_code") || null, status: s("status") };
  if (!out.id || !/^\d{10}$/.test(out.accountNumber) || !out.bankName || !out.accountName) throw new BachsHttpError("virtual account answered without its details", 502);
  return out;
}

/**
 * The Frenz NGN virtual account (docs.bachs.io/guides/virtual-accounts/overview, read 2026-12-18). ONE number per Bachs
 * account and currency, permanent. POST /v1/virtual-accounts { currency: "NGN" } creates it, or returns the same number
 * when it exists (safe to retry). Needs a key with virtual_accounts:write, and the capability active (403 before).
 * GET /v1/virtual-accounts?currency=NGN reads it (404 when there is none yet).
 */
export async function ensureBachsVirtualAccount(deps: Deps = {}): Promise<BachsVirtualAccount> {
  return toVirtualAccount(await request<Record<string, unknown>>("/v1/virtual-accounts", { method: "POST", body: { currency: "NGN" } }, deps));
}

export async function readBachsVirtualAccount(deps: Deps = {}): Promise<BachsVirtualAccount | null> {
  try {
    return toVirtualAccount(await request<Record<string, unknown>>("/v1/virtual-accounts?currency=NGN", { method: "GET" }, deps));
  } catch (e) {
    if (e instanceof BachsHttpError && e.httpStatus === 404) return null;
    throw e;
  }
}
