import "server-only";


import type { SupabaseClient } from "@supabase/supabase-js";

import { type TopupProviderId } from "@/lib/ai/credits/wallet-config";
import { chargeMatches, type ChargeProvider, type VerifiedCharge } from "@/lib/payments/charge";
import { isBachsReference, newBachsReference, type HostedRail } from "@/lib/payments/references";
import { verifyHostedByReference } from "@/lib/payments/hosted";
import { bachsChargeFor } from "@/lib/bachs/charge";
import { bachsFailureIsDefinite, createBachsCheckout } from "@/lib/bachs/client";
import { bachsEnabled } from "@/lib/bachs/config";
import { coinPurchaseByIdem, grantCoinPurchase, payWithCoins, type CoinPurchaseRow } from "@/lib/coin/pay-with-coins";
import { paystackRefusedForSure, verifyTransaction } from "@/lib/paystack/paystack";
import { SITE_URL } from "@/lib/site";

import { notifyAdvertiser } from "./ad-notify";

import { advanceCampaignProcessing } from "./media-processing";
import { activateCampaign, checkDestination } from "./server";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  ADS ON THE EXISTING RAILS (Part 3) — no second payment system
 * ═══════════════════════════════════════════════════════════════════════════
 *
 *   quote (0197 ad_payment_quotes, written at submission)
 *     → createAdCampaignPayment: lib/payments/router.ts picks the rail for
 *       purpose `ad_campaign` → ad_payment_begin (one transaction: quote,
 *       campaigns, the attempt row in ai_topup_attempts) → the provider's
 *       hosted checkout
 *     → the provider's SIGNED webhook (or a verify-on-return that asks the
 *       provider itself) → ad_payment_settle (amount, currency, provider,
 *       purpose, window - once) → activateCampaign per campaign (idempotent)
 *
 * The browser sends a campaign id and a quote id. Never a price, a currency,
 * a provider (beyond a preference the router may honour), a duration or a
 * status - and its return from checkout proves nothing.
 *
 * ── The fallback rule ───────────────────────────────────────────────────────
 * A provider is followed by the next ONLY when it REFUSED (Paystack's own
 * message: nothing was created). A timeout, a network drop or a 5xx is
 * UNKNOWN: the attempt becomes verification_required and the application
 * stays in payment_processing. It is resolved, never replaced, by verifying
 * our own reference with Paystack.
 *
 * ── Bachs was removed (owner, 2026-10-17) ───────────────────────────────────
 * Paystack is the only rail. Rows a former provider wrote (`provider =
 * 'bachs'`) stay exactly as they are: never redirected to, never re-asked,
 * never released or settled here — a person reconciles them. See
 * docs/PAYMENTS.md "Bachs removed".
 */

type Db = SupabaseClient;
type Rpc = { ok: boolean; reason?: string; [k: string]: unknown };

export const AD_PAYSTACK_PREFIX = "frenz_ad_";
const PROVIDER_CHECK_MIN_AGE_MS = 5_000;

/** A row written by a removed provider (Bachs): held as it is, for manual reconciliation. Paystack and Flutterwave (Part 2) are live rails. */
// a row of the REMOVED 2026-10 Bachs integration (not a `_bx_` reference of today's Africa rail) is history: held, never touched
const legacyProvider = (a: { provider: string; reference?: string }) => (a.provider === "bachs" ? !isBachsReference(a.reference) : a.provider !== "paystack" && a.provider !== "flutterwave" && a.provider !== "korapay" && a.provider !== "wallet");
const liveProvider = (a: { provider: string }): AdProvider => (a.provider === "flutterwave" || a.provider === "korapay" || a.provider === "bachs" || a.provider === "wallet" ? a.provider : "paystack");
/** 2026-12-11: `wallet` = paid from the Frenz Coin wallet (0347), the rail for advertisers outside Africa */
type AdProvider = ChargeProvider | "wallet";
/** 2026-12-11: Korapay and Flutterwave are the hosted rails — our reference, asked about by reference, matched exactly */
const hostedRail = (a: { provider: string }): HostedRail | null => (a.provider === "flutterwave" || a.provider === "korapay" || a.provider === "bachs" ? a.provider : null);

const log = (event: string, fields: Record<string, unknown>) => console.info(`[ads-pay] ${event}`, fields);

/* ─────────────────────────────────── quotes ─────────────────────────────────── */

/** Record the price just locked at submission as the application's ONE open quote. */
export async function createQuote(db: Db, input: { applicationId: string; userId: string; currency: string; total: number; lines: unknown }): Promise<{ id: string; expiresAt: string }> {
  const { data: s } = await db.from("ad_platform_settings").select("quote_ttl_minutes").limit(1);
  const ttl = Number(s?.[0]?.quote_ttl_minutes ?? 30);
  const expiresAt = new Date(Date.now() + ttl * 60_000).toISOString();
  await db.from("ad_payment_quotes").update({ status: "superseded" }).eq("application_id", input.applicationId).eq("status", "open");
  const { data, error } = await db
    .from("ad_payment_quotes")
    .insert({ application_id: input.applicationId, user_id: input.userId, currency: input.currency, total_minor: input.total, lines: input.lines, expires_at: expiresAt })
    .select("id, expires_at")
    .single();
  if (error || !data) throw new Error(`ad_payment_quotes: ${error?.message}`);
  log("payment_quote_created", { applicationId: input.applicationId, quoteId: data.id, total: input.total, currency: input.currency });
  return { id: data.id as string, expiresAt: data.expires_at as string };
}

/* ─────────────────────────────────── begin ─────────────────────────────────── */

interface Attempt {
  reference: string;
  user_id: string;
  /** "paystack" — or a removed provider's name on a historical row ("bachs") */
  provider: string;
  status: string;
  item_id: string;
  amount_cents: number;
  currency: string;
  provider_currency: string | null;
  provider_amount: number | null;
  fx_minor_per_usd: number | null;
  external_id: string | null;
  checkout_url: string | null;
  provider_request: Record<string, unknown> | null;
  created_at: string;
  verified_at: string | null;
  status_reason: string | null;
  quote_id: string | null;
}

const ATTEMPT_COLUMNS = "reference, user_id, provider, status, item_id, amount_cents, currency, provider_currency, provider_amount, fx_minor_per_usd, external_id, checkout_url, provider_request, created_at, verified_at, status_reason, quote_id";

export type PaymentStart =
  | { kind: "redirect"; url: string; reference: string; provider: AdProvider }
  | { kind: "verifying"; reference: string }
  /** 0325: the free trial credit covers it all: no provider, and activation holds it for an admin */
  | { kind: "free"; campaignId: string }
  | { kind: "refused"; code: string; status: number; facts?: Record<string, unknown> };

async function openAttempt(db: Db, applicationId: string): Promise<Attempt | null> {
  const { data } = await db.from("ai_topup_attempts").select(ATTEMPT_COLUMNS).eq("purpose", "ad_campaign").eq("item_id", applicationId).in("status", ["pending", "verification_required"]).maybeSingle();
  return (data as Attempt | null) ?? null;
}

const returnUrl = (reference: string) => `${SITE_URL}/advertise/payment?reference=${encodeURIComponent(reference)}`;

/**
 * POST /api/ads/payment/create. Re-entrant: a second tap while a checkout is
 * open returns THAT checkout - never a second one (also a unique index).
 */
export async function createAdCampaignPayment(
  db: Db,
  input: { userId: string; email: string; campaignId: string; quoteId: string; /** 2026-12-11: korapay (Africa, `africaCountry` confirmed by africaCheckout) or the Frenz Coin wallet (everywhere) */ rail: "bachs" | "wallet" | null; africaCountry?: string; extension?: boolean; /** the iPhone app: Apple-bought coins only (0362) */ inApp?: boolean },
): Promise<PaymentStart> {
  const { data: settings } = await db.from("ad_platform_settings").select("payments_enabled").limit(1);
  if (settings?.[0]?.payments_enabled !== true) return { kind: "refused", code: "payments_disabled", status: 503 };

  const { data: head } = await db.from("ad_campaigns").select("id, application_id, advertisers!inner(user_id)").eq("id", input.campaignId).maybeSingle();
  const owner = (head as { advertisers?: { user_id?: string } } | null)?.advertisers?.user_id;
  if (!head || owner !== input.userId) return { kind: "refused", code: "not_found", status: 404 };
  // Part 6: an extension is paid against the campaign ITSELF (its quote is keyed to it),
  // through the same attempt ledger, providers, webhooks and settle
  const applicationId = input.extension ? (head.id as string) : ((head.application_id as string | null) ?? (head.id as string));

  // an open checkout? hand it back (double tap, two tabs, a retry)
  const open = await openAttempt(db, applicationId);
  if (open) {
    // a removed provider's open checkout is never handed back (it would send the member there): held
    if (legacyProvider(open)) return { kind: "verifying", reference: open.reference };
    if (open.status === "pending" && open.checkout_url) return { kind: "redirect", url: open.checkout_url, reference: open.reference, provider: liveProvider(open) };
    const resolved = await resolveUncertainAttempt(db, open);
    if (resolved.kind !== "refused" || resolved.code !== "released") return resolved;
  }

  // the creative and the link are re-checked right before money moves
  const { data: creatives } = await db.from("ad_creatives").select("validation_status, url_validation_status, destination_url").eq("campaign_id", applicationId).eq("status", "active");
  const cr = creatives?.[0];
  // a link still pending review may be paid for — since 0210 it goes live at once (only a BLOCKED link holds)
  if (!cr || cr.validation_status !== "valid" || !["valid", "pending"].includes(cr.url_validation_status as string) || !cr.destination_url) return { kind: "refused", code: "creative_not_valid", status: 409 };
  const dest = await checkDestination(db, cr.destination_url as string);
  if (dest.status === "blocked") return { kind: "refused", code: "destination_blocked", status: 409 };

  const { data: quote } = await db.from("ad_payment_quotes").select("id, total_minor, currency, status, expires_at").eq("id", input.quoteId).eq("application_id", applicationId).maybeSingle();
  if (!quote || quote.status !== "open") return { kind: "refused", code: "quote_invalid", status: 409 };
  if (Date.parse(quote.expires_at as string) <= Date.now()) return { kind: "refused", code: "quote_expired", status: 409 };
  const totalUsd = Number(quote.total_minor);

  // 0325: nothing to charge. The database re-checks that the total really is zero and that the credit is theirs.
  if (totalUsd === 0) {
    const { data: free, error: freeErr } = await db.rpc("ad_trial_settle", { p_user: input.userId, p_application: applicationId, p_quote: input.quoteId });
    if (freeErr) throw new Error(`ad_trial_settle: ${freeErr.message}`);
    const f = free as { ok: boolean; reason?: string; campaign_ids?: string[] };
    if (!f.ok) return { kind: "refused", code: f.reason === "quote_expired" ? "quote_expired" : "quote_invalid", status: 409 };
    await activatePaidCampaigns(db, f.campaign_ids ?? []);
    return { kind: "free", campaignId: applicationId };
  }

  // owner 2026-12-11: Korapay only, for an advertiser the route confirmed is in Africa (the quote's dollars, converted by
  // Korapay into their currency). Paystack and Flutterwave take no new payments; the rest of the world pays from the wallet.
  // something to pay: the advertiser must have picked where they pay from (a free campaign above needs no pick)
  if (!input.rail) return { kind: "refused", code: "REGION_REQUIRED", status: 400 };
  if (input.rail === "wallet") {
    log("payment_provider_selected", { applicationId, provider: "wallet", attempt: 1 });
    return beginWallet(db, input, applicationId, input.quoteId, totalUsd);
  }
  if (!bachsEnabled() || !input.africaCountry) return { kind: "refused", code: "payments_unavailable", status: 503 };
  log("payment_provider_selected", { applicationId, provider: "bachs", attempt: 1, country: input.africaCountry });
  return beginBachs(db, { ...input, africaCountry: input.africaCountry }, applicationId, input.quoteId, totalUsd);
}

/**
 * The fallback rule, on its own so it can be tested: try the router's
 * candidates in order and move on ONLY after a refusal ("provider_refused":
 * nothing was created). A checkout, an uncertain outcome ("verifying") or any
 * other refusal ends the loop - the next rail is never tried after money may
 * have been asked for.
 */
export async function firstCheckout(candidates: readonly TopupProviderId[], tryProvider: (p: TopupProviderId, index: number) => Promise<PaymentStart>): Promise<PaymentStart> {
  for (const [i, provider] of candidates.entries()) {
    const r = await tryProvider(provider, i);
    if (r.kind !== "refused" || r.code !== "provider_refused") return r;
    if (i + 1 < candidates.length) console.warn("[ads-pay] fallback_triggered", { from: provider, to: candidates[i + 1] });
  }
  // 503, never 502: Cloudflare replaces an origin 502 with its own HTML page. `code`, not the status, decides the fallback
  return { kind: "refused", code: "payment_not_started", status: 503 };
}

async function begin(db: Db, input: { userId: string }, applicationId: string, quoteId: string, reference: string, provider: AdProvider, totalUsd: number, providerCurrency: string, providerAmount: number, fx: number | null, metadata: Record<string, unknown>): Promise<PaymentStart | null> {
  const { data, error } = await db.rpc("ad_payment_begin", {
    p_user: input.userId, p_application: applicationId, p_quote: quoteId, p_reference: reference, p_provider: provider,
    p_amount_usd: totalUsd, p_provider_currency: providerCurrency, p_provider_amount: providerAmount, p_fx: fx, p_metadata: metadata,
  });
  if (error) {
    // the unique index lost a race to a parallel tap - hand back that one
    if (error.code === "23505") {
      const open = await openAttempt(db, applicationId);
      if (open?.checkout_url && !legacyProvider(open)) return { kind: "redirect", url: open.checkout_url, reference: open.reference, provider: liveProvider(open) };
      return { kind: "verifying", reference: open?.reference ?? reference };
    }
    throw new Error(`ad_payment_begin: ${error.message}`);
  }
  const r = data as Rpc;
  if (!r.ok) {
    if (r.reason === "payment_open") return { kind: "verifying", reference: String(r.reference) };
    return { kind: "refused", code: r.reason ?? "not_payable", status: r.reason === "payments_disabled" ? 503 : 409 };
  }
  return null;
}

async function release(db: Db, reference: string, status: "failed" | "abandoned" | "expired" | "verification_required" | "mismatch", reason: string): Promise<void> {
  const { error } = await db.rpc("ad_payment_release", { p_reference: reference, p_status: status, p_reason: reason });
  if (error) console.error("[ads-pay] release failed", { reference, status, error: error.message });
}

/**
 * The Korapay rail (2026-12-11): the quote's dollars as they are — Korapay converts them into the advertiser's
 * currency (DCC). The attempt pins USD and the quote's cents; the verified charge must match them exactly.
 */
async function beginBachs(db: Db, input: { userId: string; email: string; africaCountry: string }, applicationId: string, quoteId: string, totalUsd: number): Promise<PaymentStart> {
  // what Korapay charges (naira at the live rate while the account has no USD collections, or the dollars) — pinned first
  const charge = await bachsChargeFor(totalUsd, input.africaCountry);
  if (!charge.ok) return { kind: "refused", code: "payments_unavailable", status: 503 };
  const reference = newBachsReference("ad_campaign");
  let stop: PaymentStart | null;
  try {
    stop = await begin(db, input, applicationId, quoteId, reference, "bachs", totalUsd, charge.currency, charge.amountMinor, charge.fxMinorPerUsd, { quoted_usd_cents: totalUsd });
  } catch (e) {
    console.warn("[ads-pay] bachs attempt not recorded", { reference, error: String(e).slice(0, 200) });
    return { kind: "refused", code: "payments_unavailable", status: 503 };
  }
  if (stop) return stop;
  try {
    const { url, paymentCurrency } = await createBachsCheckout({ reference, charge, email: input.email, successUrl: returnUrl(reference), cancelUrl: returnUrl(reference), narration: "Frenz ad campaign" });
    await db.from("ai_topup_attempts").update({ checkout_url: url, updated_at: new Date().toISOString() }).eq("reference", reference);
    log("payment_session_created", { provider: "bachs", reference, applicationId, currency: charge.currency, amount: charge.amountMinor, paymentCurrency });
    return { kind: "redirect", url, reference, provider: "bachs" };
  } catch (e) {
    if (bachsFailureIsDefinite(e)) {
      await release(db, reference, "failed", "checkout refused by provider");
      console.warn("[ads-pay] provider refused checkout", { provider: "bachs", reference, error: e instanceof Error ? e.name : "unknown" });
      return { kind: "refused", code: "provider_refused", status: 503 };
    }
    await release(db, reference, "verification_required", "checkout outcome unknown");
    console.warn("[ads-pay] checkout outcome unknown — held for verification", { provider: "bachs", reference, error: e instanceof Error ? e.name : "unknown" });
    return { kind: "verifying", reference };
  }
}

/**
 * The wallet rail (0347): the attempt row first (provider wallet, USD, the quote's cents), then the coins are taken
 * under the attempt's reference as the idempotency key, then the same ad_payment_settle every rail uses. A settle that
 * failed leaves the coins recorded as owed: the reconcile (and the advertiser's status check) finishes it.
 */
async function beginWallet(db: Db, input: { userId: string; inApp?: boolean }, applicationId: string, quoteId: string, totalUsd: number): Promise<PaymentStart> {
  const reference = `frenz_ad_wl_${crypto.randomUUID()}`;
  let stop: PaymentStart | null;
  try {
    stop = await begin(db, input, applicationId, quoteId, reference, "wallet", totalUsd, "USD", totalUsd, null, { quoted_usd_cents: totalUsd });
  } catch (e) {
    console.warn("[ads-pay] wallet attempt not recorded", { reference, error: String(e).slice(0, 200) });
    return { kind: "refused", code: "payments_unavailable", status: 503 };
  }
  if (stop) return stop;
  const paid = await payWithCoins({ userId: input.userId, purpose: "ad_campaign", item: applicationId, cents: totalUsd, label: "Frenz ad campaign", idem: reference, inApp: input.inApp });
  if (!paid.ok) {
    // nothing was taken: the attempt is closed so the advertiser can fund the wallet and try again
    await release(db, reference, "failed", `wallet ${paid.reason}`);
    if (paid.reason === "insufficient" && "availableCents" in paid) return { kind: "refused", code: "wallet_insufficient", status: 402, facts: { availableCents: paid.availableCents, neededCents: paid.neededCents } };
    if (paid.reason === "apple_coins_insufficient") return { kind: "refused", code: "apple_coins_insufficient", status: 402 };
    return { kind: "refused", code: "wallet_unavailable", status: 409 };
  }
  log("payment_session_created", { provider: "wallet", reference, applicationId, currency: "USD", amount: totalUsd });
  await grantCoinPurchase({ reference: paid.reference, user_id: input.userId, purpose: "ad_campaign", item_id: applicationId, cents: totalUsd, idem: reference, status: paid.status });
  // the status page reads the attempt: paid at once, or finished by the reconcile
  return { kind: "verifying", reference };
}

/** The grant half of a wallet ad payment (lib/coin/pay-with-coins.ts) — ad_payment_settle is idempotent. */
export async function settleWalletAdAttempt(db: Db, coin: CoinPurchaseRow): Promise<boolean> {
  const r = await settleVerified(db, { reference: coin.idem, provider: "wallet", paidAmount: Number(coin.cents), paidCurrency: "USD", chargeId: coin.reference, externalId: null, fullPaymentAsserted: false, via: "wallet" });
  return r.ok === true;
}

/** A wallet attempt still open: its coins were taken (finish the settle) or never were (close it, after a minute). */
async function resolveWalletAttempt(db: Db, a: Attempt): Promise<"settled" | "released" | "pending"> {
  const coin = await coinPurchaseByIdem(a.user_id, "ad_campaign", a.reference);
  if (coin) return (await grantCoinPurchase(coin)) ? "settled" : "pending";
  if (Date.now() - Date.parse(a.created_at) < 60_000) return "pending";
  await release(db, a.reference, "failed", "wallet payment never taken");
  return "released";
}

/** Ask the hosted rail (Korapay or Flutterwave) about one of our ad references and act on the answer (verify-on-return, uncertain attempts, reconcile). */
async function askHosted(db: Db, a: Attempt, rail: HostedRail, given?: VerifiedCharge): Promise<"settled" | "released" | "held" | "pending"> {
  const charge = given && given.provider === rail ? given : await verifyHostedByReference(a.reference);
  if (charge.status === "success") {
    if (charge.reference !== a.reference) return "pending";
    /*
      🔴 Part 2.1: EXACTLY the amount and currency on the attempt row (lib/payments/charge.ts). ad_payment_settle
      allows "at least" (one unit of rounding, kept as it is for Paystack), so a Flutterwave over- or underpayment
      is stopped here and held as a mismatch for review — no campaign goes live on it.
    */
    const match = chargeMatches(charge, { provider: rail, reference: a.reference, amountMinor: Number(a.provider_amount ?? a.amount_cents), currency: a.provider_currency ?? a.currency });
    if (!match.ok) {
      await release(db, a.reference, "mismatch", `${rail} ${match.mismatch}: paid ${charge.amountMinor ?? "?"} ${charge.currency ?? "?"}`);
      console.error("[ads-pay] payment_mismatch", { reference: a.reference, provider: rail, mismatch: match.mismatch });
      // money moved: HELD for review — never "released", which would let a new checkout open
      return "held";
    }
    // ad_payment_settle checks provider, amount and currency against the attempt row again — never this charge's word alone
    await settleVerified(db, { reference: a.reference, provider: rail, paidAmount: charge.amountMinor, paidCurrency: charge.currency, chargeId: charge.externalId, externalId: charge.externalId, fullPaymentAsserted: false, via: given ? `${rail} webhook` : `${rail} verify` });
    return "settled";
  }
  // a checkout whose link was never handed out, unknown to Flutterwave: never created
  if (charge.status === "not_found" && !a.checkout_url) {
    await release(db, a.reference, "failed", "checkout never created");
    return "released";
  }
  if (charge.status === "failed") {
    await release(db, a.reference, "failed", charge.reason ?? "payment failed");
    return "released";
  }
  if ((charge.status === "abandoned" || charge.status === "not_found") && Date.now() - Date.parse(a.created_at) > 30 * 60_000) {
    await release(db, a.reference, "abandoned", "checkout abandoned");
    return "released";
  }
  return "pending";
}

/** A hosted rail's webhook door for an ad reference (Flutterwave, Korapay): the charge was ALREADY re-verified with the rail's API. */
export async function handleFlutterwaveAdCharge(db: Db, charge: VerifiedCharge): Promise<string> {
  if (!charge.reference) return "ad charge without reference";
  const { data } = await db.from("ai_topup_attempts").select(ATTEMPT_COLUMNS).eq("reference", charge.reference).eq("purpose", "ad_campaign").maybeSingle();
  const a = data as Attempt | null;
  const rail = a ? hostedRail(a) : null;
  if (!a || !rail || rail !== charge.provider) return "ad attempt not found";
  const out = await askHosted(db, a, rail, charge);
  if (out === "pending") throw new Error("ad payment still pending");
  return `ad ${out}`;
}

/**
 * An attempt whose checkout creation had an unknown outcome. Resolved,
 * never replaced: verify our reference with Paystack. Paid → settle. Exists
 * unpaid → nobody ever saw its page, so it is released (a new attempt is
 * safe). Unknown to Paystack → never created, released. A removed provider's
 * row is held as it is — nothing here can ask Bachs anything any more.
 */
export async function resolveUncertainAttempt(db: Db, a: Attempt): Promise<PaymentStart> {
  if (legacyProvider(a)) return { kind: "verifying", reference: a.reference };
  if (a.provider === "wallet") {
    const out = await resolveWalletAttempt(db, a).catch(() => "pending" as const);
    return out === "released" ? { kind: "refused", code: "released", status: 409 } : { kind: "verifying", reference: a.reference };
  }
  if (a.status === "pending" && a.checkout_url) return { kind: "redirect", url: a.checkout_url, reference: a.reference, provider: liveProvider(a) };
  const rail = hostedRail(a);
  if (rail) {
    try {
      const out = await askHosted(db, a, rail);
      return out === "released" ? { kind: "refused", code: "released", status: 409 } : { kind: "verifying", reference: a.reference };
    } catch {
      return { kind: "verifying", reference: a.reference };
    }
  }
  try {
    const charge = await verifyTransaction(a.reference);
    if (charge.status === "success") {
      await settleVerified(db, { reference: a.reference, provider: "paystack", paidAmount: Number(charge.amount), paidCurrency: charge.currency ?? null, chargeId: charge.id ? String(charge.id) : null, externalId: null, fullPaymentAsserted: false, via: "paystack verify" });
      return { kind: "verifying", reference: a.reference };
    }
    await release(db, a.reference, "abandoned", "checkout created but never shown");
    return { kind: "refused", code: "released", status: 409 };
  } catch (e) {
    // Part 4.2: only Paystack's own 4xx ("Transaction reference not found") — a 5xx or a missing key is not proof it was never created
    if (paystackRefusedForSure(e)) {
      // "Transaction reference not found": it was never created
      await release(db, a.reference, "failed", "checkout never created");
      return { kind: "refused", code: "released", status: 409 };
    }
    return { kind: "verifying", reference: a.reference };
  }
}

/* ─────────────────────────────── settle + activate ─────────────────────────────── */

export interface SettleInput {
  reference: string;
  provider: AdProvider;
  paidAmount: number | null;
  paidCurrency: string | null;
  chargeId: string | null;
  externalId: string | null;
  /** a provider's own "paid in full" assertion (the SQL's p_full_payment_asserted); Paystack always sends false — the amount is checked */
  fullPaymentAsserted: boolean;
  via: string;
}

/**
 * The one door from "the provider says paid" to "paid campaigns". Callers:
 * the signed webhooks and the verify-on-return (which asked the provider with
 * our secret key). Idempotent in the database; activation idempotent after it.
 */
export async function settleVerified(db: Db, s: SettleInput): Promise<Rpc> {
  const { data, error } = await db.rpc("ad_payment_settle", {
    p_reference: s.reference, p_provider: s.provider, p_paid_amount: s.paidAmount, p_paid_currency: s.paidCurrency,
    p_charge_id: s.chargeId, p_external_id: s.externalId, p_full_payment_asserted: s.fullPaymentAsserted, p_via: s.via,
  });
  if (error) throw new Error(`ad_payment_settle: ${error.message}`);
  const r = data as Rpc;
  if (r.ok) {
    // 0218: the admins hear about the advertiser payment (lib/admin/funding-alerts.ts)
    void import("@/lib/admin/funding-alerts").then((m) => m.flushFundingAlertsSoon()).catch(() => {});
    if (!r.already) log("payment_verified", { reference: s.reference, provider: s.provider, via: s.via });
    const ext = r.extension as { ok?: boolean; reason?: string; campaign_id?: string; new_end_at?: string; already?: boolean } | true | undefined;
    if (ext && typeof ext === "object") {
      // Part 6: an extension payment moves its campaign's end, once (ad_apply_extension)
      if (ext.campaign_id && !ext.already) {
        log(ext.ok ? "campaign_extended" : "extension_held", { reference: s.reference, campaignId: ext.campaign_id, endAt: ext.new_end_at });
        await notifyAdvertiser(db, ext.campaign_id, ext.ok ? { kind: "extended", endAt: ext.new_end_at ?? null } : { kind: "extension_held" });
      }
    } else if (!ext) {
      const ids = (r.campaign_ids as string[] | null) ?? [];
      if (!r.already) for (const id of ids) await notifyAdvertiser(db, id, { kind: "payment_verified" });
      await activatePaidCampaigns(db, ids);
    }
  } else if (r.reason === "mismatch") {
    console.error("[ads-pay] payment_mismatch", { reference: s.reference, provider: s.provider, detail: r.detail, paid: s.paidAmount, currency: s.paidCurrency });
  } else {
    console.warn("[ads-pay] payment_verification_failed", { reference: s.reference, provider: s.provider, reason: r.reason, detail: r.detail });
  }
  return r;
}

/**
 * Make paid campaigns live. Safe to run any number of times: an active
 * campaign answers already_active and is never extended; a failure leaves
 * the campaign paid, to be retried by the next webhook delivery, the
 * advertiser's status check or the admin.
 */
export async function activatePaidCampaigns(db: Db, campaignIds: readonly string[]): Promise<void> {
  for (const id of campaignIds) {
    try {
      log("campaign_activation_started", { campaignId: id });
      // 0208: a video Stream finished since the upload is published first, so it can go live now
      await advanceCampaignProcessing(db, id).catch(() => {});
      const r = await activateCampaign(db, id, { id: null, role: "system" });
      if (r.ok) {
        if (!r.already_active) {
          log("campaign_activated", { campaignId: id, slot: r.slot, end: r.end_at });
          await notifyAdvertiser(db, id, { kind: "activated", endAt: (r.end_at as string | null) ?? null });
        }
      } else {
        console.warn("[ads-pay] campaign_activation_failed", { campaignId: id, reason: r.reason, flags: r.flags });
        if (r.reason === "flagged") await notifyAdvertiser(db, id, Array.isArray(r.flags) && (r.flags as string[]).includes("trial_review") ? { kind: "trial_review" } : { kind: "needs_review" });
      }
    } catch (e) {
      console.error("[ads-pay] campaign_activation_failed", { campaignId: id, error: String(e).slice(0, 200) });
    }
  }
}

/* ─────────────────────────────── status (return) ─────────────────────────────── */

export interface PaymentView {
  reference: string;
  /** "paystack", or a removed provider's name on a historical payment */
  provider: string;
  /** what the advertiser should see */
  state: "verifying" | "paid" | "activating" | "live" | "failed" | "cancelled" | "expired" | "review" | "refunded" | "chargeback";
  paymentStatus: string;
  amountUsdCents: number;
  providerAmount: number | null;
  providerCurrency: string | null;
  campaigns: { id: string; name: string; status: string; startAt: string | null; endAt: string | null; durationDays: number | null; extraDays: number; placement: string | null; format: string | null }[];
  /** Part 6: present when this payment extends an existing campaign */
  extension?: { status: string; days: number; extraDays: number; newEndAt: string | null } | null;
}

/**
 * GET /api/ads/payment/[reference]. Reads our state; when the payment is
 * still pending, asks the PROVIDER (with our key) once - the browser's return
 * proves nothing by itself. Converges with the webhook on the same settle.
 */
export async function adPaymentStatus(db: Db, userId: string, reference: string): Promise<PaymentView | null> {
  const load = async () => (await db.from("ai_topup_attempts").select(ATTEMPT_COLUMNS).eq("reference", reference).eq("purpose", "ad_campaign").maybeSingle()).data as Attempt | null;
  let a = await load();
  if (!a || a.user_id !== userId) return null;

  if ((a.status === "pending" || a.status === "verification_required") && Date.now() - Date.parse(a.created_at) > PROVIDER_CHECK_MIN_AGE_MS) {
    await askProvider(db, a).catch((e) => console.warn("[ads-pay] provider check failed", { reference, error: String(e).slice(0, 160) }));
    a = (await load()) ?? a;
  }

  // Part 6: an extension payment belongs to ONE existing campaign (item_id), not to an application
  const { data: extRow } = await db.from("ad_campaign_extensions").select("status, days, extra_days, new_end_at").eq("payment_reference", reference).maybeSingle();
  const ext = extRow as { status: string; days: number; extra_days: number; new_end_at: string | null } | null;
  const base = db.from("ad_campaigns").select("id, name, status, start_at, end_at, duration_days, extra_days, ad_placements(name, format_code)");
  const { data: rows } = ext ? await base.eq("id", a.item_id) : await base.eq("application_id", a.item_id).eq("payment_reference", reference);
  const campaigns = ((rows ?? []) as unknown as { id: string; name: string; status: string; start_at: string | null; end_at: string | null; duration_days: number | null; extra_days: number; ad_placements: { name: string; format_code: string } | null }[]).map((c) => ({
    id: c.id, name: c.name, status: c.status, startAt: c.start_at, endAt: c.end_at, durationDays: c.duration_days, extraDays: c.extra_days ?? 0, placement: c.ad_placements?.name ?? null, format: c.ad_placements?.format_code ?? null,
  }));

  if (ext) return { ...view(a, campaigns), extension: { status: ext.status, days: ext.days, extraDays: ext.extra_days, newEndAt: ext.new_end_at } };

  // paid but not live yet: activation is retried here (idempotent)
  if (a.status === "success" && campaigns.some((c) => c.status === "paid")) {
    await activatePaidCampaigns(db, campaigns.filter((c) => c.status === "paid").map((c) => c.id));
    return adPaymentStatusNoProbe(db, a, campaigns);
  }
  return view(a, campaigns);
}

async function adPaymentStatusNoProbe(db: Db, a: Attempt, before: PaymentView["campaigns"]): Promise<PaymentView> {
  const { data } = await db.from("ad_campaigns").select("id, status, start_at, end_at").in("id", before.map((c) => c.id));
  const now = new Map(((data ?? []) as { id: string; status: string; start_at: string | null; end_at: string | null }[]).map((c) => [c.id, c]));
  return view(a, before.map((c) => ({ ...c, status: now.get(c.id)?.status ?? c.status, startAt: now.get(c.id)?.start_at ?? c.startAt, endAt: now.get(c.id)?.end_at ?? c.endAt })));
}

export function paymentState(paymentStatus: string, campaignStatuses: readonly string[]): PaymentView["state"] {
  switch (paymentStatus) {
    case "success":
      if (campaignStatuses.length && campaignStatuses.every((s) => s === "active")) return "live";
      if (campaignStatuses.some((s) => s === "validating")) return "review";
      return campaignStatuses.some((s) => s === "paid") ? "activating" : "paid";
    case "failed":
      return "failed";
    case "abandoned":
      return "cancelled";
    case "expired":
      return "expired";
    case "mismatch":
    case "verification_required":
      return paymentStatus === "mismatch" ? "review" : "verifying";
    case "refunded":
    case "partially_refunded":
      return "refunded";
    case "chargeback":
      return "chargeback";
    default:
      return "verifying";
  }
}

function view(a: Attempt, campaigns: PaymentView["campaigns"]): PaymentView {
  return {
    reference: a.reference,
    provider: a.provider,
    state: paymentState(a.status, campaigns.map((c) => c.status)),
    paymentStatus: a.status,
    amountUsdCents: Number(a.amount_cents),
    providerAmount: a.provider_amount === null ? null : Number(a.provider_amount),
    providerCurrency: a.provider_currency,
    campaigns,
  };
}

/** Ask the provider what happened to a pending attempt (verify-on-return, reconciliation). */
/**
 * Part 5 — an admin's "Recheck" of ONE ad payment: exactly the sweep's step (askProvider) for an OPEN attempt, so it
 * settles through the same ad_payment_settle (idempotent) or releases on the same evidence. A settled, released or
 * removed-provider attempt is answered as it stands — never re-asked.
 */
export async function reconcileAdAttempt(db: Db, reference: string): Promise<"checked" | "not_open" | "not_found"> {
  const { data } = await db.from("ai_topup_attempts").select(ATTEMPT_COLUMNS).eq("reference", reference).eq("purpose", "ad_campaign").maybeSingle();
  const a = data as Attempt | null;
  if (!a) return "not_found";
  if (!["pending", "verification_required"].includes(a.status)) return "not_open";
  await askProvider(db, a);
  return "checked";
}

async function askProvider(db: Db, a: Attempt): Promise<void> {
  // a removed provider's row: never re-asked, never released — held for manual reconciliation
  if (legacyProvider(a)) return;
  if (a.provider === "wallet") {
    await resolveWalletAttempt(db, a);
    return;
  }
  if (a.status === "verification_required" && !a.checkout_url) {
    await resolveUncertainAttempt(db, a);
    return;
  }
  const rail = hostedRail(a);
  if (rail) {
    await askHosted(db, a, rail);
    return;
  }
  if (a.provider === "paystack") {
    const charge = await verifyTransaction(a.reference);
    if (charge.status === "success") {
      await settleVerified(db, { reference: a.reference, provider: "paystack", paidAmount: Number(charge.amount), paidCurrency: charge.currency ?? null, chargeId: charge.id ? String(charge.id) : null, externalId: null, fullPaymentAsserted: false, via: "paystack verify" });
    } else if (charge.status === "failed") {
      await release(db, a.reference, "failed", charge.gateway_response ?? "payment failed");
    } else if (charge.status === "abandoned" && Date.now() - Date.parse(a.created_at) > 30 * 60_000) {
      await release(db, a.reference, "abandoned", "checkout abandoned");
    }
    return;
  }
}

/* ─────────────────────────────────── webhooks ─────────────────────────────────── */

/** Paystack charge.success for an ad (purpose frenz_ad_campaign). */
export async function handlePaystackAdCharge(db: Db, data: { reference?: string; amount?: number; currency?: string; id?: number }): Promise<string> {
  if (!data.reference) return "ad charge without reference";
  const r = await settleVerified(db, { reference: data.reference, provider: "paystack", paidAmount: Number(data.amount), paidCurrency: data.currency ?? null, chargeId: data.id ? String(data.id) : null, externalId: null, fullPaymentAsserted: false, via: "paystack webhook" });
  return r.ok ? `ad paid${r.already ? " (again)" : ""}` : `ad not settled: ${r.reason}`;
}

/**
 * Paystack refund.* / charge.dispute.* for an ad. The original reference is
 * read from every place Paystack's payloads carry it (transaction_reference,
 * transaction.reference, reference); an event for any other purpose is not
 * ours and returns null so the existing handlers proceed unchanged.
 */
export async function handlePaystackAdReversal(db: Db, event: string, data: Record<string, unknown>): Promise<string | null> {
  const tx = (data.transaction ?? null) as { reference?: unknown } | null;
  const ref = [data.transaction_reference, tx?.reference, data.reference].find((v): v is string => typeof v === "string" && v.startsWith(AD_PAYSTACK_PREFIX));
  if (!ref) return null;
  let kind: "refund" | "chargeback" | "chargeback_won" | null = null;
  if (event === "refund.processed") kind = "refund";
  else if (event === "charge.dispute.create") kind = "chargeback";
  else if (event === "charge.dispute.resolve") kind = String(data.resolution ?? "").toLowerCase() === "declined" ? "chargeback_won" : "chargeback";
  if (!kind) return "ad reversal: no change";
  const amount = kind === "refund" && typeof data.amount === "number" ? data.amount : null;
  return reverse(db, ref, kind, amount, typeof data.reason === "string" ? data.reason : event);
}

async function reverse(db: Db, reference: string, kind: "refund" | "chargeback" | "chargeback_won", amount: number | null, reason: string): Promise<string> {
  const { data, error } = await db.rpc("ad_payment_reverse", { p_reference: reference, p_kind: kind, p_amount: amount, p_reason: reason.slice(0, 200) });
  if (error) throw new Error(`ad_payment_reverse: ${error.message}`);
  const r = data as Rpc;
  console.warn(`[ads-pay] ${kind === "refund" ? "payment_refunded" : "payment_chargeback"}`, { reference, kind, status: r.status, ok: r.ok, reason: r.reason });
  return `ad ${kind}: ${r.ok ? r.status : r.reason}`;
}

/* ─────────────────────────────── reconciliation ─────────────────────────────── */

/**
 * Confirm pending ad payments with the PROVIDER, with nobody watching
 * (2026-10-09: a payment succeeded, the webhook never arrived, and the
 * attempt stayed "pending" because the only fallback check ran while the
 * return page was open — and the page stops asking after a minute). Run by
 * the 10-minute reconcile cron and the hourly housekeeping. Paystack rows
 * only: a removed provider's rows are held for a person.
 *
 * Bounded: attempts between 2 minutes (give the webhook its chance) and 48
 * hours old, at most 25 per run, oldest first. Each goes through the same
 * askProvider → settleVerified → activation path the return page uses, so the
 * provider stays the only authority and a run can never double-settle.
 */
export async function reconcilePendingAdPayments(db: Db, now: number = Date.now()): Promise<{ checked: number; settled: number }> {
  const { data } = await db
    .from("ai_topup_attempts")
    .select(ATTEMPT_COLUMNS)
    .eq("purpose", "ad_campaign")
    .in("provider", ["paystack", "flutterwave", "korapay", "bachs", "wallet"])
    .in("status", ["pending", "verification_required"])
    .lt("created_at", new Date(now - 2 * 60_000).toISOString())
    .gt("created_at", new Date(now - 48 * 3_600_000).toISOString())
    .order("created_at", { ascending: true })
    .limit(25);
  const attempts = (data ?? []) as Attempt[];
  let settled = 0;
  for (const a of attempts) {
    try {
      await askProvider(db, a);
      const { data: after } = await db.from("ai_topup_attempts").select("status").eq("reference", a.reference).maybeSingle();
      if (after?.status === "success") settled += 1;
    } catch (e) {
      console.warn("[ads-pay] reconcile check failed", { reference: a.reference, error: String(e).slice(0, 160) });
    }
  }
  if (attempts.length) console.info("[ads-pay] reconciled", { checked: attempts.length, settled });
  return { checked: attempts.length, settled };
}
