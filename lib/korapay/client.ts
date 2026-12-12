import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { getKorapayConfig, type KorapayConfig } from "@/lib/korapay/config";
import type { ChargeStatus, VerifiedCharge } from "@/lib/payments/charge";

import { KORAPAY_RELAY_KEY_HEADER, KORAPAY_RELAY_MARKER_HEADER, KORAPAY_RELAY_MARKER_VALUE, korapayCallNeedsRelay, korapayRelayTarget } from "./relay";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  A MINIMAL KORAPAY CLIENT (2026-12-11) — fetch, no SDK
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Checked against developers.korapay.com on 2026-12-11:
 *   · hosted checkout (Checkout Redirect): POST /charges/initialize with amount, currency, reference,
 *     customer { email, name }, redirect_url, notification_url, channels, metadata → data.checkout_url.
 *     The member comes back to redirect_url?reference=… — a hint only, never proof.
 *   · Dynamic Currency Conversion: currency = USD (what the price is in), payment_currency = the member's own
 *     currency, settlement_currency = USD. Must be switched on in the Kora dashboard (Settings → Settlements).
 *   · verify: GET /charges/{reference} → data.{reference, status, amount, amount_paid, currency, …}
 *   · webhooks: `x-korapay-signature` = HMAC-SHA256 (hex) of JSON.stringify(body.data) with the SECRET key. The
 *     webhook is only a NUDGE: the charge is re-verified with the API before anything is granted.
 *
 * ⚠️ Amounts are MAJOR units (the docs' examples: "amount": "2000.00"). Only two-decimal currencies are read exactly; a
 * verified charge in any other currency, or an amount we cannot parse exactly, can never match an attempt (→ review).
 * ⚠️ With DCC the docs do not say which currency verify reports. A charge reported in USD is matched exactly against the
 * dollar price; one reported in the member's currency cannot be matched and is HELD for an admin (fail closed).
 */

const TIMEOUT_MS = 15_000;
/** Currencies whose minor unit is 1/100 — the only ones read exactly. */
const TWO_DECIMAL = new Set(["USD", "NGN", "GHS", "KES", "ZAR", "EGP", "TZS"]);

/**
 * The member's own currency per country, for DCC — only currencies Korapay collects in. A country not listed pays the
 * dollar price by card. XAF / XOF have no minor unit, but DCC converts on Korapay's side, so we never send them an amount.
 */
export const KORAPAY_LOCAL_CURRENCY: Readonly<Record<string, string>> = {
  NG: "NGN",
  GH: "GHS",
  KE: "KES",
  ZA: "ZAR",
  EG: "EGP",
  TZ: "TZS",
  CM: "XAF",
  CF: "XAF",
  TD: "XAF",
  CG: "XAF",
  GQ: "XAF",
  GA: "XAF",
  BJ: "XOF",
  BF: "XOF",
  CI: "XOF",
  GW: "XOF",
  ML: "XOF",
  NE: "XOF",
  SN: "XOF",
  TG: "XOF",
};

/** The methods Korapay offers per currency (docs: pay_with_bank is ZAR only, mobile money for the mobile-money markets). */
export function korapayChannels(paymentCurrency: string | null): string[] {
  switch (paymentCurrency) {
    case "NGN":
      return ["card", "bank_transfer"];
    case "ZAR":
      return ["card", "pay_with_bank"];
    case "GHS":
    case "KES":
    case "TZS":
    case "XAF":
    case "XOF":
      return ["card", "mobile_money"];
    default:
      return ["card"];
  }
}

/** Korapay ANSWERED with a refusal; `httpStatus` says whose fault (4xx: a decision, 5xx: Korapay failing). */
export class KorapayHttpError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
    this.name = "KorapayHttpError";
  }
}

/** We refused BEFORE calling Korapay (bad input / not configured): certainly nothing was created there. */
export class KorapayLocalRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KorapayLocalRefusal";
  }
}

/** Did the request DEFINITELY not create anything? Only a 4xx from Korapay or our own refusal; a timeout or 5xx is UNKNOWN. */
export function korapayFailureIsDefinite(e: unknown): boolean {
  if (e instanceof KorapayLocalRefusal) return true;
  return e instanceof KorapayHttpError && e.httpStatus >= 400 && e.httpStatus < 500;
}

type Fetch = typeof fetch;
interface Deps {
  cfg?: KorapayConfig;
  fetch?: Fetch;
}

async function request<T>(path: string, init: { method?: "GET" | "POST"; body?: unknown } = {}, deps: Deps & { env?: Record<string, string | undefined> } = {}): Promise<T> {
  const cfg = deps.cfg ?? getKorapayConfig();
  if (!cfg.secretKey) throw new KorapayLocalRefusal("Korapay is not configured");
  const method = init.method ?? "GET";
  // payouts only: through the Railway worker's whitelisted IP when KORAPAY_VIA_WORKER=1 (lib/korapay/relay.ts)
  const target = korapayCallNeedsRelay(method, path) ? korapayRelayTarget(deps.env) : ({ kind: "direct" } as const);
  if (target.kind === "misconfigured") throw new KorapayLocalRefusal("The Korapay payout relay is switched on but WORKER_SECRET is not set");
  const res =
    target.kind === "relay"
      ? await (deps.fetch ?? fetch)(target.url, {
          method: "POST",
          headers: { "x-worker-secret": target.secret, [KORAPAY_RELAY_KEY_HEADER]: cfg.secretKey, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ method, path, body: init.body }),
          signal: AbortSignal.timeout(TIMEOUT_MS + 5_000),
          cache: "no-store",
        })
      : await (deps.fetch ?? fetch)(`${cfg.apiBase}${path}`, {
          method,
          headers: { Authorization: `Bearer ${cfg.secretKey}`, "Content-Type": "application/json", Accept: "application/json" },
          body: init.body ? JSON.stringify(init.body) : undefined,
          signal: AbortSignal.timeout(TIMEOUT_MS),
          cache: "no-store",
        });
  // 🔴 not marked = the relay or the edge answered, NOT Korapay: a plain Error, read as UNKNOWN, never as a refusal
  if (target.kind === "relay" && res.headers.get(KORAPAY_RELAY_MARKER_HEADER) !== KORAPAY_RELAY_MARKER_VALUE) throw new Error(`The route to Korapay failed (${res.status})`);
  // a non-JSON body (an HTML 5xx page) throws SyntaxError here: unknown, by design
  const json = (await res.json()) as { status?: boolean; message?: string } & T;
  if (!res.ok || json.status !== true) throw new KorapayHttpError(typeof json.message === "string" ? json.message.slice(0, 200) : `Korapay ${path} failed`, res.ok ? 400 : res.status);
  return json;
}

/**
 * Our return URL with OUR reference on it (2026-12-11). Paystack appended `reference` to the return; Korapay's docs do not
 * promise it, so the reference travels in the URL we give — the return page can confirm the payment at once (the
 * webhook settles it either way). An existing `reference` is left as it is.
 */
export function korapayReturnUrl(url: string, reference: string): string {
  if (/[?&]reference=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}reference=${encodeURIComponent(reference)}`;
}

/** Integer minor units → the major-unit number Korapay expects (two-decimal currencies only). */
export function korapayMajor(minor: number, currency: string): number {
  if (!TWO_DECIMAL.has(currency.toUpperCase())) throw new KorapayLocalRefusal(`unsupported currency ${currency}`);
  if (!Number.isInteger(minor) || minor <= 0) throw new KorapayLocalRefusal("amount must be a positive whole number of minor units");
  return minor / 100;
}

/** A major-unit amount ("19.99", 19.99, "2000.00") → integer minor units EXACTLY, or null (never float rounding). */
export function korapayMinor(major: unknown, currency: string | null): number | null {
  if (!currency || !TWO_DECIMAL.has(currency.toUpperCase())) return null;
  const text = typeof major === "number" ? (Number.isFinite(major) ? String(major) : "") : typeof major === "string" ? major.trim() : "";
  const m = /^(\d{1,13})(?:\.(\d{1,2})0*)?$/.exec(text);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

/* ─────────────────────────────── checkout ─────────────────────────────── */

/** What a checkout charges: USD cents (Korapay may convert, DCC) or a local amount in minor units (Bachs: `bachsChargeFor`). */
export interface KorapayChargeAmount {
  currency: string;
  amountMinor: number;
}

export interface KorapayCheckoutInput {
  reference: string;
  /** The amount and currency the checkout charges — the same pair the attempt row pins (lib/korapay/charge.ts). */
  charge: KorapayChargeAmount;
  email: string;
  name?: string | null;
  redirectUrl: string;
  notificationUrl?: string;
  narration: string;
  /** The edge/device country: picks the DCC payment currency (USD charges only). */
  country: string;
  /** Echoed back; informational only — settlement never reads it. At most 5 keys, names A-Z a-z 0-9 -. */
  metadata?: Record<string, string>;
}

const REFERENCE_RE = /^[A-Za-z0-9_-]{8,100}$/;

function cleanMetadata(m: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!m) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(m)) {
    if (Object.keys(out).length >= 5) break;
    if (/^[A-Za-z0-9-]{1,20}$/.test(k) && v) out[k] = String(v).slice(0, 100);
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Opens a hosted Korapay checkout and returns its link.
 *   · A USD charge: with DCC on and a local currency for the country, the member pays in that currency. If Korapay refuses
 *     the conversion for sure (a 4xx — nothing was created), the same reference is retried ONCE as a plain dollar card
 *     checkout, so the member is never stuck.
 *   · A local charge (NGN, 2026-12-11): exactly that amount in that currency, with that currency's methods. No retry.
 * Throws; classify with `korapayFailureIsDefinite`.
 */
export async function createKorapayCheckout(input: KorapayCheckoutInput, deps: Deps = {}): Promise<{ url: string; paymentCurrency: string }> {
  // Korapay refuses a reference over 50 characters (lib/payments/references.ts KORAPAY_REFERENCE_MAX)
  if (!REFERENCE_RE.test(input.reference) || input.reference.length > 50) throw new KorapayLocalRefusal("bad reference");
  const cfg = deps.cfg ?? getKorapayConfig();
  const currency = input.charge.currency.toUpperCase();
  const amount = korapayMajor(input.charge.amountMinor, currency);
  const usd = currency === "USD";
  const local = usd && cfg.dcc ? (KORAPAY_LOCAL_CURRENCY[input.country.toUpperCase()] ?? null) : null;
  const base = {
    amount,
    currency,
    reference: input.reference,
    redirect_url: input.redirectUrl,
    ...(input.notificationUrl ? { notification_url: input.notificationUrl } : {}),
    narration: input.narration.slice(0, 120),
    customer: { email: input.email, ...(input.name ? { name: input.name.slice(0, 80) } : {}) },
    ...(cleanMetadata(input.metadata) ? { metadata: cleanMetadata(input.metadata) } : {}),
  };
  const open = async (paymentCurrency: string | null) => {
    const channels = korapayChannels(paymentCurrency ?? currency);
    const out = await request<{ data?: { checkout_url?: string }; customer?: { checkout_url?: string } }>(
      "/charges/initialize",
      { method: "POST", body: { ...base, ...(paymentCurrency ? { payment_currency: paymentCurrency, settlement_currency: "USD" } : {}), channels, default_channel: channels[0] } },
      { ...deps, cfg },
    );
    // the docs put checkout_url under data (redirect) and under customer (DCC sample): read both
    const url = out.data?.checkout_url ?? out.customer?.checkout_url;
    // a "success" with no link is not a refusal we understand: unknown
    if (typeof url !== "string" || !/^https:\/\//.test(url)) throw new KorapayHttpError("checkout answered without a link", 502);
    return { url, paymentCurrency: paymentCurrency ?? currency };
  };
  if (!local) return open(null);
  try {
    return await open(local);
  } catch (e) {
    if (!korapayFailureIsDefinite(e)) throw e;
    console.warn("[korapay] conversion checkout refused — opening a dollar card checkout", { currency: local, error: e instanceof Error ? e.message : "unknown" });
    return open(null);
  }
}

/* ─────────────────────────────── verification ─────────────────────────────── */

interface RawCharge {
  reference?: string;
  payment_reference?: string;
  status?: string;
  amount?: number | string;
  amount_paid?: number | string;
  currency?: string;
  payment_method?: string;
  channel?: string;
  transaction_date?: string;
  paid_at?: string;
  created_at?: string;
  message?: string;
  customer?: { email?: string } | null;
}

/** Korapay's words → ours. Anything unrecognised is PENDING (never final). */
export function mapKorapayStatus(status: unknown): ChargeStatus {
  switch (String(status ?? "").toLowerCase()) {
    case "success":
    case "successful":
      return "success";
    case "failed":
      return "failed";
    case "cancelled":
    case "abandoned":
    case "expired":
      return "abandoned";
    default:
      return "pending";
  }
}

export function toKorapayCharge(t: RawCharge): VerifiedCharge {
  const currency = typeof t.currency === "string" ? t.currency.toUpperCase() : null;
  // amount_paid is what the member actually paid; amount the charge's own price — the paid figure is the one that counts
  const paid = t.amount_paid !== undefined && t.amount_paid !== null && t.amount_paid !== "" ? t.amount_paid : t.amount;
  return {
    provider: "korapay",
    reference: typeof t.reference === "string" ? t.reference : null,
    externalId: typeof t.payment_reference === "string" ? t.payment_reference : typeof t.reference === "string" ? t.reference : null,
    status: mapKorapayStatus(t.status),
    amountMinor: korapayMinor(paid, currency),
    currency,
    channel: typeof t.payment_method === "string" ? t.payment_method : typeof t.channel === "string" ? t.channel : null,
    paidAt: typeof t.transaction_date === "string" ? t.transaction_date : typeof t.paid_at === "string" ? t.paid_at : typeof t.created_at === "string" ? t.created_at : null,
    reason: typeof t.message === "string" ? t.message.slice(0, 120) : null,
    customerEmail: typeof t.customer?.email === "string" ? t.customer.email.trim().toLowerCase() : null,
  };
}

const notFound = (reference: string): VerifiedCharge => ({ provider: "korapay", reference, externalId: null, status: "not_found", amountMinor: null, currency: null, channel: null, paidAt: null, reason: null });

/** Verify by OUR reference — the return page, the webhook (after the signature), and the sweeps. */
export async function verifyKorapayByReference(reference: string, deps: Deps = {}): Promise<VerifiedCharge> {
  if (!REFERENCE_RE.test(reference)) throw new KorapayLocalRefusal("bad reference");
  try {
    const out = await request<{ data?: RawCharge }>(`/charges/${encodeURIComponent(reference)}`, {}, deps);
    return toKorapayCharge(out.data ?? {});
  } catch (e) {
    // a 404 (or a 400 "not found") means Korapay holds no charge for this reference
    if (e instanceof KorapayHttpError && (e.httpStatus === 404 || (e.httpStatus === 400 && /not\s*found|does not exist|invalid reference/i.test(e.message)))) return notFound(reference);
    throw e;
  }
}

/* ─────────────────────────────── webhooks ─────────────────────────────── */

/**
 * `x-korapay-signature` must be the HMAC-SHA256 (hex) of JSON.stringify(body.data) with the secret key (Korapay's own Node
 * example). Constant time; a missing key, header or data is a refusal. Proves the SENDER only — the charge is still
 * re-verified with the API before anything is granted.
 */
export function verifyKorapaySignatureWith(header: string | null, data: unknown, secretKey: string): boolean {
  if (!secretKey || !header || data === undefined) return false;
  const expected = createHmac("sha256", secretKey).update(JSON.stringify(data)).digest("hex");
  const a = Buffer.from(header.trim().toLowerCase());
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function verifyKorapaySignature(header: string | null, data: unknown): boolean {
  return verifyKorapaySignatureWith(header, data, getKorapayConfig().secretKey);
}

/* ───────────────────────────── payouts (2026-12-11) ───────────────────────────── */
/*
  Withdrawals into African banks leave through Korapay (owner: "withdrawals off Paystack / Flutterwave … Korapay
  payouts"). From Korapay's docs (developers.korapay.com/docs/payout-via-api, payout-utilities, webhooks, errors):
    POST /transactions/disburse   { reference (unique, ≥5), destination { type bank_account, amount (two decimals),
                                    currency, narration, bank_account { bank, account }, customer { name, email } } }
                                  → data.status "processing" | "success" | "failed"
    GET  /transactions/:reference → the payout by our reference
    POST /misc/banks/resolve      { bank, account, currency: country code } → data.account_name (Nigeria, Kenya)
    webhook transfer.success | transfer.failed, data { reference, status, amount, fee, currency }
  A 5xx or an unclear answer on disburse is NOT a failure: the docs say verify the payout first — "unknown" here.
  A reused reference is refused ("Duplicate Transaction Reference"), so one reference per withdrawal can never pay twice.
*/

export type KorapayPayoutVerdict = { kind: "success" } | { kind: "failed"; status: string } | { kind: "not_found" } | { kind: "unknown"; status?: string };

/** A bank account's holder, as Korapay names it (Nigerian and Kenyan banks). Throws on any failure. */
export async function resolveKorapayAccount(input: { bankCode: string; accountNumber: string; country: "NG" | "KE" }, deps: Deps = {}): Promise<string> {
  const out = await request<{ data?: { account_name?: string } }>("/misc/banks/resolve", { method: "POST", body: { bank: input.bankCode, account: input.accountNumber, currency: input.country } }, deps);
  const name = out.data?.account_name;
  if (typeof name !== "string" || !name.trim()) throw new KorapayHttpError("Korapay returned no account name", 400);
  return name.trim();
}

/** Send one bank payout. `amountMinor` in the currency's minor units (kobo). Returns Korapay's status word. */
export async function createKorapayPayout(input: { reference: string; amountMinor: number; currency: string; bankCode: string; accountNumber: string; name: string; email: string; narration: string }, deps: Deps = {}): Promise<{ status: string }> {
  if (!REFERENCE_RE.test(input.reference)) throw new KorapayLocalRefusal("bad reference");
  const amount = korapayMajor(input.amountMinor, input.currency);
  const out = await request<{ data?: { status?: string; reference?: string } }>(
    "/transactions/disburse",
    {
      method: "POST",
      body: {
        reference: input.reference,
        destination: {
          type: "bank_account",
          amount,
          currency: input.currency.toUpperCase(),
          narration: input.narration.slice(0, 100),
          bank_account: { bank: input.bankCode, account: input.accountNumber },
          customer: { name: input.name.slice(0, 100), email: input.email },
        },
      },
    },
    deps,
  );
  return { status: String(out.data?.status ?? "processing").toLowerCase() };
}

/** What Korapay says about one of our payout references right now. Only success / failed / not found are verdicts. */
export async function verifyKorapayPayout(reference: string, deps: Deps = {}): Promise<KorapayPayoutVerdict> {
  try {
    const out = await request<{ data?: { status?: string; reference?: string } }>(`/transactions/${encodeURIComponent(reference)}`, {}, deps);
    if (out.data?.reference && out.data.reference !== reference) return { kind: "unknown" };
    const st = String(out.data?.status ?? "").toLowerCase();
    if (st === "success" || st === "successful") return { kind: "success" };
    if (st === "failed" || st === "reversed") return { kind: "failed", status: st };
    return { kind: "unknown", status: st || undefined };
  } catch (e) {
    if (e instanceof KorapayHttpError && e.httpStatus === 404) return { kind: "not_found" };
    return { kind: "unknown" };
  }
}

/** The banks Korapay pays into in a country (NG / KE / ZA): name and code. Throws on any failure. */
export async function listKorapayBanks(country: "NG" | "KE" | "ZA", deps: Deps = {}): Promise<{ name: string; code: string }[]> {
  const out = await request<{ data?: { name?: string; code?: string }[] }>(`/misc/banks?countryCode=${country}`, {}, deps);
  return (out.data ?? []).filter((b): b is { name: string; code: string } => typeof b.name === "string" && typeof b.code === "string" && !!b.code).map((b) => ({ name: b.name.trim(), code: b.code.trim() }));
}
