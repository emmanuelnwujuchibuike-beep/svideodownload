import { createHmac, timingSafeEqual } from "node:crypto";

import { getPaystackConfig } from "@/lib/paystack/config";
import type { BillingPlan } from "@/lib/monetization/types";

/**
 * Minimal Paystack client over the REST API (no SDK). Dormant unless a secret key
 * is configured — and the config now comes from the ADMIN DASHBOARD (the `settings`
 * table, key `paystack`), falling back to the legacy env vars. See lib/paystack/config.ts.
 *
 * Paystack signs webhooks with HMAC-SHA512 of the raw body using the SECRET key.
 */

const BASE = "https://api.paystack.co";

export async function paystackEnabled(): Promise<boolean> {
  const { secretKey } = await getPaystackConfig();
  return !!secretKey;
}

export async function planCodeForPlan(plan: BillingPlan): Promise<string | null> {
  const { planPro, planBusiness } = await getPaystackConfig();
  if (plan === "pro") return planPro || null;
  if (plan === "business") return planBusiness || null;
  return null;
}

export async function planForPlanCode(code: string | undefined | null): Promise<BillingPlan> {
  const { planPro, planBusiness } = await getPaystackConfig();
  if (code && code === planBusiness) return "business";
  if (code && code === planPro) return "pro";
  return "free";
}

async function paystack<T = Record<string, unknown>>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const { secretKey } = await getPaystackConfig();
  if (!secretKey) throw new PaystackNotConfiguredError();
  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json()) as T & { status?: boolean; message?: string };
  if (!res.ok || json.status === false) {
    throw new PaystackHttpError(json.message || `Paystack ${path} failed`, res.status);
  }
  return json;
}

/**
 * Paystack ANSWERED with a refusal, and this is its HTTP status (Part 12 follow-up). A 4xx is
 * Paystack's own decision; a 5xx is Paystack failing, which says nothing about whether the request
 * took effect. Still an `Error` with the same message, so every existing caller behaves as before.
 * (A timeout, a dropped connection or a non-JSON body never reaches here — those throw their own
 * TimeoutError / AbortError / TypeError / SyntaxError.)
 */
export class PaystackHttpError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
    this.name = "PaystackHttpError";
  }
}

/** No secret key: thrown BEFORE any request leaves, so nothing can exist at Paystack (Part 4.2). Same message as before. */
export class PaystackNotConfiguredError extends Error {
  constructor() {
    super("Paystack is not configured");
    this.name = "PaystackNotConfiguredError";
  }
}

/**
 * For a request that MOVES MONEY (a transfer): only a 4xx answer is a definite "this did not
 * happen". Anything else — 5xx, a timeout, a dropped connection, a body that is not JSON — leaves
 * the outcome UNKNOWN, and the caller must reconcile by reference instead of assuming failure.
 */
export function paystackRefusedForSure(e: unknown): boolean {
  return e instanceof PaystackHttpError && e.httpStatus >= 400 && e.httpStatus < 500;
}

/** The same authenticated request, for the payout rail (lib/rewards/paystack-payouts.ts). */
export const paystackRequest = paystack;

/** The plan's amount (in kobo). Paystack's initialize requires an amount even
 * when a plan is passed, so we read it from the plan to stay correct. */
/** A Paystack plan's own price (minor units) and currency — null when it can't be read. */
export async function planFacts(planCode: string): Promise<{ amount: number; currency: string } | null> {
  try {
    const p = await paystack<{ data: { amount?: number; currency?: string } }>(`/plan/${planCode}`);
    const amount = Number(p.data?.amount);
    return Number.isFinite(amount) && amount > 0 ? { amount, currency: String(p.data?.currency ?? "") } : null;
  } catch {
    return null;
  }
}

async function planAmount(planCode: string): Promise<number | undefined> {
  try {
    const p = await paystack<{ data: { amount: number } }>(`/plan/${planCode}`);
    return p.data?.amount;
  } catch {
    return undefined;
  }
}

/**
 * Starts a subscription checkout: initialize a transaction tied to a plan and
 * return Paystack's hosted authorization URL to redirect the user to.
 */
export async function initializeTransaction(opts: {
  email: string;
  planCode: string;
  userId: string;
  callbackUrl: string;
  /** 0167: extra metadata echoed back on every event of the subscription — the AI plans set purpose and ai_plan so the webhook routes them away from the site-plan sync. */
  metadata?: Record<string, string>;
  /** Part 3: OUR reference (the AI plans' attempt row), so the first charge can be verified and recovered. Absent = Paystack picks one (site plans, as before). */
  reference?: string;
  /** Part 3: the plan amount the caller already read (and stored on its attempt) — saves the second read. */
  amount?: number;
}): Promise<string> {
  const amount = opts.amount ?? (await planAmount(opts.planCode));
  const data = await paystack<{ data: { authorization_url: string } }>(
    "/transaction/initialize",
    {
      method: "POST",
      body: {
        email: opts.email,
        plan: opts.planCode,
        // Required by the API; the plan amount governs the actual charge.
        ...(amount != null ? { amount } : {}),
        ...(opts.reference ? { reference: opts.reference } : {}),
        callback_url: opts.callbackUrl,
        metadata: { ...(opts.metadata ?? {}), user_id: opts.userId },
      },
    },
  );
  return data.data.authorization_url;
}

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  A ONE-OFF AI BALANCE TOP-UP
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-09-09, standing rule §13: "Use the existing integrated Paystack
 * payment infrastructure. Do NOT create a second payment provider."
 *
 * ── 🔴 A CHARGE, NOT A SUBSCRIPTION ─────────────────────────────────────────
 *
 * `initializeTransaction` above takes a PLAN and creates a recurring
 * subscription. A balance top-up is the opposite: one payment, no plan, no
 * renewal. Passing a plan code would enrol somebody in a monthly charge for
 * what they thought was a single purchase — so this deliberately does not
 * accept one, rather than defaulting it to null and hoping.
 *
 * ── 🔴 THE CURRENCY IS EXPLICIT, AND THAT IS THE POINT ──────────────────────
 *
 * Paystack amounts are in the SUBUNIT of the account's currency and the API
 * does not report which one it assumed. `500` on an NGN account is ₦5.00; on a
 * USD account it is $5.00 — different by roughly a factor of 1,500, with
 * nothing in the response to distinguish them. Stating it means a mismatch is
 * refused at checkout instead of silently mispricing every sale.
 *
 * ── The reference is OURS, and it is the idempotency key ────────────────────
 *
 * Paystack echoes it back on the webhook, and `credit_ai_balance` has a unique
 * index on it — so a delivery repeated three times credits once. Generated by
 * the caller rather than here, because the caller is the one that must be able
 * to recognise it later.
 */
export async function initializeAiTopup(opts: {
  email: string;
  userId: string;
  /** Minor units — cents, kobo, pesewas. Never a decimal. */
  amount: number;
  currency: string;
  reference: string;
  callbackUrl: string;
  /**
   * Which wallet this deposit is for. Defaults to the AI (Clean) wallet the
   * function has always credited; Character Replace passes its own purpose
   * (Part 3, §3) so the webhook and verify-on-return route the credit to the
   * product balance and never to the AI one.
   */
  purpose?: typeof AI_TOPUP_PURPOSE | typeof CHARACTER_REPLACE_TOPUP_PURPOSE;
  /** The wallet amount and the conversion this charge pays for (lib/ai/character-replace/topup-fx.ts). Server-set; never from a browser. */
  pin?: { ai_topup_cents: number; wallet_currency: string; charged_currency: string; fx_minor_per_usd: number | null; ai_topup_pack?: string | null; ai_topup_credits?: number };
}): Promise<string> {
  const data = await paystack<{ data: { authorization_url: string } }>(
    "/transaction/initialize",
    {
      method: "POST",
      body: {
        email: opts.email,
        amount: opts.amount,
        currency: opts.currency,
        reference: opts.reference,
        callback_url: opts.callbackUrl,
        /*
          🔴 `purpose` is what the webhook branches on. Without it an AI top-up
          is indistinguishable from a subscription charge, and `syncPaystackEvent`
          would try to resolve it to a plan — finding none, and quietly doing
          nothing with somebody's money.
        */
        metadata: {
          user_id: opts.userId,
          purpose: opts.purpose ?? AI_TOPUP_PURPOSE,
          ...(opts.pin ?? { ai_topup_cents: opts.amount }),
        },
      },
    },
  );
  return data.data.authorization_url;
}

/**
 * The marker that says a `charge.success` is a Frenz AI top-up.
 *
 * A constant rather than a string literal in two files, because the webhook and
 * the initializer have to agree exactly and they are never read together.
 */
export const AI_TOPUP_PURPOSE = "frenz_ai_topup";
/** A Character Replace recharge. Its own purpose, so no branch can confuse the two wallets. */
export const CHARACTER_REPLACE_TOPUP_PURPOSE = "frenz_cr_topup";
/** 0197: an advertiser paying for a campaign. Its own purpose, so the webhook can never credit a wallet with it. */
export const AD_CAMPAIGN_PURPOSE = "frenz_ad_campaign";

/**
 * A hosted checkout for an ad campaign (lib/ads-platform/payment-server.ts).
 * Amount and currency are the server's quote, converted by the server; the
 * metadata names the application and the quote so the webhook can tie the
 * charge back without trusting anything the browser said.
 */
export async function initializeAdCheckout(opts: {
  email: string;
  userId: string;
  amount: number;
  currency: string;
  reference: string;
  callbackUrl: string;
  metadata: Record<string, string | number | null>;
}): Promise<string> {
  const data = await paystack<{ data: { authorization_url: string } }>("/transaction/initialize", {
    method: "POST",
    body: {
      email: opts.email,
      amount: opts.amount,
      currency: opts.currency,
      reference: opts.reference,
      callback_url: opts.callbackUrl,
      metadata: { ...opts.metadata, user_id: opts.userId, purpose: AD_CAMPAIGN_PURPOSE },
    },
  });
  return data.data.authorization_url;
}

/** 0227: a subscriber paying for a creator's SUB. Its own purpose: it can never credit an AI wallet or touch a plan. */
export const SUB_PURPOSE = "frenz_sub";
/** A Pro / Business (site plan) checkout on Paystack (2026-11-28) — echoed back with `site_plan`, so a charge whose plan code is missing still names its plan. */
export const SITE_PLAN_PURPOSE = "frenz_site_plan";

/** A hosted checkout for a SUB purchase (lib/sub/checkout.ts): the server's amount, currency and reference. */
export async function initializeSubCheckout(opts: { email: string; userId: string; amount: number; currency: string; reference: string; callbackUrl: string; metadata: Record<string, string | number | null> }): Promise<string> {
  const data = await paystack<{ data: { authorization_url: string } }>("/transaction/initialize", {
    method: "POST",
    body: { email: opts.email, amount: opts.amount, currency: opts.currency, reference: opts.reference, callback_url: opts.callbackUrl, metadata: { ...opts.metadata, user_id: opts.userId, purpose: SUB_PURPOSE } },
  });
  return data.data.authorization_url;
}

/** 0268: a member paying for the blue tick. Its own purpose: it can never credit a wallet, touch a plan or settle a SUB. */
export const VERIFICATION_PURPOSE = "frenz_verification";

/** A hosted checkout for paid verification (lib/social/paid-verification.ts): the server's amount, currency and reference. */
export async function initializeVerificationCheckout(opts: { email: string; userId: string; amount: number; currency: string; reference: string; callbackUrl: string; metadata: Record<string, string | number | null> }): Promise<string> {
  const data = await paystack<{ data: { authorization_url: string } }>("/transaction/initialize", {
    method: "POST",
    body: { email: opts.email, amount: opts.amount, currency: opts.currency, reference: opts.reference, callback_url: opts.callbackUrl, metadata: { ...opts.metadata, user_id: opts.userId, purpose: VERIFICATION_PURPOSE } },
  });
  return data.data.authorization_url;
}

/** 0299: a Frenz Coin deposit (lib/coin/deposits.ts). Its own purpose: it can never credit AI Credits, touch a plan or settle a SUB. */
export const COIN_DEPOSIT_PURPOSE = "frenz_coin_deposit";

/** A hosted checkout for a Frenz Coin deposit: the server's amount (the naira the attempt row pinned), currency and reference. */
export async function initializeCoinDepositCheckout(opts: { email: string; userId: string; amount: number; currency: string; reference: string; callbackUrl: string; metadata: Record<string, string | number | null> }): Promise<string> {
  const data = await paystack<{ data: { authorization_url: string } }>("/transaction/initialize", {
    method: "POST",
    body: { email: opts.email, amount: opts.amount, currency: opts.currency, reference: opts.reference, callback_url: opts.callbackUrl, metadata: { ...opts.metadata, user_id: opts.userId, purpose: COIN_DEPOSIT_PURPOSE } },
  });
  return data.data.authorization_url;
}

/**
 * Did a checkout INITIALIZE fail for sure (nothing was created), or is the outcome unknown?
 * Definite: Paystack's own 4xx answer, or no key (nothing was sent). Everything else is
 * UNKNOWN: a timeout, a dropped connection, a body that is not JSON, and — Part 4.2 — a
 * Paystack 5xx (a JSON 5xx used to count as a refusal, yet Paystack failing says nothing
 * about whether the transaction was created) or any unrecognised error. An unknown outcome
 * must not open a second checkout or fall back to another rail; the reference is verified.
 * Never for a VERIFY call: "no key" is not "never created" there — use `paystackRefusedForSure`.
 */
export function paystackFailureIsDefinite(e: unknown): boolean {
  return paystackRefusedForSure(e) || e instanceof PaystackNotConfiguredError;
}

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  ASK PAYSTACK WHAT ACTUALLY HAPPENED TO A TRANSACTION
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-09-09: "i just recharged but it didnt show in the dashboard."
 *
 * ── 🔴 WHY A WEBHOOK ALONE WAS NOT ENOUGH ───────────────────────────────────
 *
 * The webhook is the authority and stays the authority — but it is delivered to
 * us out of band, and there are three ordinary ways a member can be looking at
 * a stale balance thirty seconds after paying:
 *
 *   · the redirect back from Paystack RACES the delivery, and usually wins;
 *   · the webhook URL is not configured on the Paystack dashboard at all, which
 *     is a settings screen we do not control and cannot detect from here;
 *   · a delivery failed and is waiting on Paystack's retry schedule.
 *
 * In all three the money moved and the member sees nothing. This is the read
 * that resolves it: the browser tells us a REFERENCE, and we ask Paystack — on
 * our own server, with our own secret key — what became of it.
 *
 * ── 🔴 THE BROWSER SUPPLIES AN IDENTIFIER, NEVER AN OUTCOME ─────────────────
 *
 * §13: "Payment confirmation must be verified server-side. Do not credit the
 * balance based solely on a frontend success callback." That rule is about
 * TRUSTING the callback, and nothing here does: the status, the amount and the
 * currency in the returned object are Paystack's own, fetched over TLS with the
 * secret key. A forged reference verifies as somebody else's transaction or as
 * nothing at all, and the caller checks the metadata before crediting anybody.
 */
export interface PaystackVerifiedCharge {
  /** Paystack's own transaction id (0197: kept as the ad payment's charge id). */
  id?: number;
  /** "success", "failed", "abandoned"… Paystack's own word for it. */
  status?: string;
  /** Minor units, in `currency`. What SETTLED, not what we asked for. */
  amount?: number;
  currency?: string;
  reference?: string;
  metadata?: { user_id?: string; purpose?: string; ai_topup_cents?: number | string; wallet_currency?: string; charged_currency?: string; fx_minor_per_usd?: number | string | null; ai_topup_pack?: string | null; ai_topup_credits?: number | string; site_plan?: string };
  /**
   * The receipt fields (2026-09-13). `gateway_response` is Paystack's
   * CUSTOMER-FACING status line — "Approved", "Insufficient Funds",
   * "Declined" — and is the only provider text that ever reaches a member.
   */
  gateway_response?: string | null;
  channel?: string | null;
  paid_at?: string | null;
  /** Part 3.1: the plan a subscription charge was for, as Paystack recorded it (a code, or an object with one). */
  plan?: string | { plan_code?: string } | null;
  plan_object?: { plan_code?: string } | null;
  customer?: { customer_code?: string; email?: string } | null;
  /**
   * How it was paid (owner 2026-12-01: subscriptions take every method). `reusable` = Paystack can charge this same
   * method again (a card, Google Pay) — then renewals are set up on it; Apple Pay, a bank transfer or USSD are not.
   */
  authorization?: { authorization_code?: string | null; reusable?: boolean | null; channel?: string | null } | null;
}

/** The plan code on a verified charge, whichever shape Paystack used. */
export function verifiedPlanCode(c: PaystackVerifiedCharge): string | null {
  if (typeof c.plan === "string" && c.plan) return c.plan;
  if (c.plan && typeof c.plan === "object" && typeof c.plan.plan_code === "string") return c.plan.plan_code;
  return typeof c.plan_object?.plan_code === "string" ? c.plan_object.plan_code : null;
}

export async function verifyTransaction(reference: string): Promise<PaystackVerifiedCharge> {
  const data = await paystack<{ data: PaystackVerifiedCharge }>(
    `/transaction/verify/${encodeURIComponent(reference)}`,
  );
  return data.data ?? {};
}

/** Hosted link for a member to update card / cancel their subscription. */
export async function subscriptionManageLink(subscriptionCode: string): Promise<string> {
  const data = await paystack<{ data: { link: string } }>(
    `/subscription/${subscriptionCode}/manage/link`,
  );
  return data.data.link;
}

export async function verifyPaystackSignature(payload: string, header: string | null): Promise<boolean> {
  const { secretKey } = await getPaystackConfig();
  if (!secretKey || !header) return false;
  const hash = createHmac("sha512", secretKey).update(payload).digest("hex");
  try {
    return timingSafeEqual(Buffer.from(hash), Buffer.from(header));
  } catch {
    return false;
  }
}

/*
  ── The NEW Paystack webhook signature (Phase 4C.1, owner 2026-12-01) ──────────────────────────────────────────────
  Header `Paystack-Signature: t=<unix seconds>,v1=<key id>:<hex>[,v1=<key id>:<hex>…]`. Each v1 is a lowercase-hex
  HMAC-SHA512 (128 chars) of `${t}.${rawBody}`, keyed with the FULL webhook signing secret INCLUDING its `whsec_`
  prefix. More than one v1 appears while Paystack rotates the signing secret: any one that matches ours is enough.
  Unknown fields are ignored; a missing / repeated / malformed `t`, a malformed v1, or a timestamp more than 300 s
  from our clock rejects the whole header. The secret is server-only env (PAYSTACK_WEBHOOK_SIGNING_SECRET), never
  the `settings` table (admin-readable through RLS) and never logged.
*/
export const PAYSTACK_SIGNATURE_TOLERANCE_S = 300;

export interface PaystackSignatureHeader {
  timestamp: number;
  /** [keyId, lowercase hex signature] for every v1 entry, in header order. */
  v1: [string, string][];
}

/** Parses the header strictly. null = malformed (never "partly valid"). */
export function parsePaystackSignatureHeader(header: string): PaystackSignatureHeader | null {
  let t: string | null = null;
  let tSeen = 0;
  const v1: [string, string][] = [];
  for (const raw of header.split(",")) {
    const part = raw.trim();
    if (!part) continue;
    const eq = part.indexOf("=");
    if (eq <= 0) return null;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (name === "t") {
      tSeen += 1;
      t = value;
    } else if (name === "v1") {
      const colon = value.indexOf(":");
      if (colon <= 0) return null;
      const keyId = value.slice(0, colon);
      const sig = value.slice(colon + 1);
      if (!/^[A-Za-z0-9_.-]{1,128}$/.test(keyId) || !/^[0-9a-f]{128}$/.test(sig)) return null;
      v1.push([keyId, sig]);
    }
    // any other field: ignored (Paystack's rule), never trusted
  }
  if (tSeen !== 1 || t === null || !/^[0-9]{1,12}$/.test(t) || v1.length === 0) return null;
  return { timestamp: Number(t), v1 };
}

export type PaystackSignatureResult = { ok: true; keyId: string } | { ok: false; reason: "no_secret" | "malformed" | "stale" | "mismatch" };

/** Pure: verifies a `Paystack-Signature` header against the exact raw body. */
export function checkPaystackSignatureV2(rawBody: string, header: string, secret: string, nowMs = Date.now()): PaystackSignatureResult {
  if (!secret.startsWith("whsec_") || secret.length <= "whsec_".length) return { ok: false, reason: "no_secret" };
  const parsed = parsePaystackSignatureHeader(header);
  if (!parsed) return { ok: false, reason: "malformed" };
  if (Math.abs(Math.floor(nowMs / 1000) - parsed.timestamp) > PAYSTACK_SIGNATURE_TOLERANCE_S) return { ok: false, reason: "stale" };
  const expected = Buffer.from(createHmac("sha512", secret).update(`${parsed.timestamp}.${rawBody}`).digest("hex"));
  let match: string | null = null;
  for (const [keyId, sig] of parsed.v1) {
    // every entry is compared (constant time, equal lengths guaranteed by the parser) — no early exit on a hit
    if (timingSafeEqual(expected, Buffer.from(sig)) && match === null) match = keyId;
  }
  return match === null ? { ok: false, reason: "mismatch" } : { ok: true, keyId: match };
}

/** The webhook signing secret: server-only env. Empty = the new header cannot be verified (fail closed). */
export function paystackWebhookSigningSecret(env: Record<string, string | undefined> = process.env): string {
  return env.PAYSTACK_WEBHOOK_SIGNING_SECRET?.trim() ?? "";
}

/*
  ── SUBSCRIPTIONS WITH EVERY PAYMENT METHOD (owner 2026-12-01: "users globally able to sub with Apple Pay or any other
  method by Paystack, not just card and bank transfer") ──────────────────────────────────────────────────────────────
  A checkout that names a Paystack PLAN only offers methods that can renew (card, bank) — that is why top-ups showed every
  method and Pro showed two. So a Pro / Business checkout now charges the plan's OWN price once, with no plan attached:
  Paystack's checkout then offers every method switched on for the account (card, Apple Pay, Google Pay, bank transfer,
  USSD…). After it is paid, renewals are set up on the same method when Paystack can charge it again
  (lib/paystack/site-plan-verify.ts); otherwise the paid period simply ends on its date.
*/
export async function initializeSitePlanCharge(opts: { email: string; userId: string; amount: number; currency: string; callbackUrl: string; plan: "pro" | "business" }): Promise<string> {
  const data = await paystack<{ data: { authorization_url: string } }>("/transaction/initialize", {
    method: "POST",
    body: {
      email: opts.email,
      amount: opts.amount,
      ...(opts.currency ? { currency: opts.currency } : {}),
      callback_url: opts.callbackUrl,
      metadata: { user_id: opts.userId, purpose: SITE_PLAN_PURPOSE, site_plan: opts.plan },
    },
  });
  return data.data.authorization_url;
}

/** Start a Paystack subscription on a method Paystack can charge again, first debit on `startDate`. Null = refused. */
export async function createSubscriptionOnAuthorization(opts: { customer: string; planCode: string; authorizationCode: string; startDate: string }): Promise<{ subscriptionCode: string; emailToken: string | null } | null> {
  try {
    const data = await paystack<{ data?: { subscription_code?: string; email_token?: string } }>("/subscription", {
      method: "POST",
      body: { customer: opts.customer, plan: opts.planCode, authorization: opts.authorizationCode, start_date: opts.startDate },
    });
    return data.data?.subscription_code ? { subscriptionCode: data.data.subscription_code, emailToken: data.data.email_token ?? null } : null;
  } catch {
    return null;
  }
}

/** Shapes of the webhook payloads we care about. */
export interface PaystackEventData {
  customer?: { email?: string; customer_code?: string };
  plan?: { plan_code?: string };
  subscription_code?: string;
  email_token?: string;
  next_payment_date?: string;
  status?: string;
  /**
   * 🔴 What this payment was FOR. A Frenz AI top-up and a subscription charge
   * both arrive as `charge.success`, and this is the only thing that tells them
   * apart — see the branch in the webhook route.
   */
  metadata?: { user_id?: string; purpose?: string; ai_topup_cents?: number | string; wallet_currency?: string; charged_currency?: string; fx_minor_per_usd?: number | string | null; ai_topup_pack?: string | null; ai_topup_credits?: number | string; site_plan?: string };
  /**
   * Minor units, as PAYSTACK reports them.
   *
   * ⚠️ Trusted over our own metadata when crediting, and that ordering is
   * deliberate: this is what was actually settled. `ai_topup_cents` is what we
   * asked for, and if the two ever disagree the money that moved is the truth.
   */
  amount?: number;
  currency?: string;
  /** Our own reference, echoed back. The idempotency key for the credit. */
  reference?: string;
  /** Receipt fields — see PaystackVerifiedCharge. */
  gateway_response?: string | null;
  channel?: string | null;
  paid_at?: string | null;
  /** refund.processed: the refunded charge's reference (0227, SUB reversals) */
  transaction_reference?: string;
  /** charge.dispute.*: the disputed charge */
  transaction?: { reference?: string };
}

/**
 * ── 2026-09-21: WHAT PAYSTACK HOLDS FOR A PLAN CODE ─────────────────────────
 * The owner pasted a payment-page slug where a `PLN_…` plan code belongs, and
 * every "Get AI Pro" answered "Plan not found" behind a generic sentence.
 * The admin panel's "Check with Paystack" reads the plan back so a wrong code
 * is caught at the moment it is typed: the name, the amount, the currency and
 * the interval Paystack will actually charge. Never the secret.
 */
export interface PaystackPlanFacts {
  planCode: string;
  name: string;
  /** In the subunit of the plan's currency (kobo for NGN, cents for USD). */
  amount: number;
  currency: string;
  interval: string;
  active: boolean;
}

export async function readPaystackPlan(planCode: string): Promise<PaystackPlanFacts> {
  const p = await paystack<{ data: { plan_code?: string; name?: string; amount?: number; currency?: string; interval?: string; is_deleted?: boolean; is_archived?: boolean } }>(`/plan/${encodeURIComponent(planCode)}`);
  const d = p.data ?? {};
  return {
    planCode: typeof d.plan_code === "string" ? d.plan_code : planCode,
    name: typeof d.name === "string" ? d.name : "",
    amount: typeof d.amount === "number" ? d.amount : 0,
    currency: typeof d.currency === "string" ? d.currency : "",
    interval: typeof d.interval === "string" ? d.interval : "",
    active: !d.is_deleted && !d.is_archived,
  };
}

/** Paystack's own words for a plan code it does not know — the checkout route names the cause instead of "try again". */
export function isPaystackPlanNotFound(e: unknown): boolean {
  return /plan (id\/code specified is invalid|not found)/i.test(String(e));
}
