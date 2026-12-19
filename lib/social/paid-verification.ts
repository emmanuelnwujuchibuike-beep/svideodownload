import "server-only";

import { chargeMatches, type VerifiedCharge } from "@/lib/payments/charge";
import { hostedReference, newBachsReference, type HostedRail } from "@/lib/payments/references";
import { verifyHostedByReference } from "@/lib/payments/hosted";
import { bachsChargeFor } from "@/lib/bachs/charge";
import { bachsFailureIsDefinite, createBachsCheckout } from "@/lib/bachs/client";
import { bachsEnabled } from "@/lib/bachs/config";
import { type RailAttempt } from "@/lib/payments/router";
import { paystackRefusedForSure, VERIFICATION_PURPOSE, verifyTransaction } from "@/lib/paystack/paystack";
import { SITE_URL } from "@/lib/site";
import { recordVerificationEvent } from "@/lib/social/verification";
import { normalizePaidVerification, PAID_VERIFICATION_KEY, paidVerificationExpiry, type PaidVerificationConfig } from "@/lib/social/paid-verification-config";
import { classifyVerification } from "@/lib/sub/guards";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  PAYING FOR THE BLUE TICK (0268, owner 2026-10-22)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 *   start    the admin's price, converted to the checkout currency at the live rate (the same quote
 *            subscriptions use), one Paystack checkout with our own reference and purpose;
 *   confirm  ONLY on Paystack's own verified charge (the webhook, or the return page asking with the
 *            reference): success, the currency we asked for, at least the amount we asked for. The
 *            purchase flips initiated → paid in ONE conditional update, so a webhook and a return page
 *            racing can never both grant; the call that wins grants the tick through the audited path
 *            an admin's direct issue uses (an approved request + a verification_events row);
 *   expire   the daily sweep takes back a PAID tick whose period ended without a renewal — never a
 *            tick granted by review or by an admin.
 */

type Row = Record<string, unknown>;
const REF_PREFIX = "frenz_vf_";
const MISSING = (m: string) => /does not exist|could not find|schema cache/i.test(m);

/** 2026-12-11: a blue tick paid from the Frenz Coin wallet — never asked of a payment provider */
const WALLET_REF_PREFIX = `${REF_PREFIX}wl_`;
const isWalletVerificationReference = (r: unknown): boolean => typeof r === "string" && r.startsWith(WALLET_REF_PREFIX);
export const isVerificationReference = (r: unknown): r is string => typeof r === "string" && r.startsWith(REF_PREFIX) && r.length <= 100;

export async function getPaidVerificationConfig(): Promise<PaidVerificationConfig> {
  try {
    const { data } = await createAdminClient().from("settings").select("value").eq("key", PAID_VERIFICATION_KEY).maybeSingle();
    return normalizePaidVerification((data as Row | null)?.value);
  } catch {
    return normalizePaidVerification(null);
  }
}

export async function setPaidVerificationConfig(raw: unknown): Promise<PaidVerificationConfig> {
  const cfg = normalizePaidVerification(raw);
  const { error } = await createAdminClient().from("settings").upsert({ key: PAID_VERIFICATION_KEY, value: cfg }, { onConflict: "key" });
  if (error) throw new Error(error.message);
  return cfg;
}

/** What the member's page shows: the offer, and their paid tick's end (null = none, or for good). */
export async function paidVerificationOffer(userId: string): Promise<{ config: PaidVerificationConfig; paidUntil: string | null; lifetime: boolean }> {
  const config = await getPaidVerificationConfig();
  try {
    const { data } = await createAdminClient().from("verification_purchases").select("expires_at").eq("user_id", userId).eq("status", "paid").is("expired_at", null).order("paid_at", { ascending: false }).limit(5);
    const rows = (data ?? []) as Row[];
    const lifetime = rows.some((r) => r.expires_at == null);
    const ends = rows.map((r) => r.expires_at as string | null).filter((e): e is string => !!e).sort();
    return { config, paidUntil: ends.at(-1) ?? null, lifetime };
  } catch {
    return { config, paidUntil: null, lifetime: false };
  }
}

type StartResult = { ok: true; url: string; reused: boolean } | { ok: false; error: string; status: number };

export async function startVerificationCheckout(input: { userId: string; email: string; /** the country africaCheckout confirmed (2026-12-11) */ africaCountry: string }): Promise<StartResult> {
  const cfg = await getPaidVerificationConfig();
  if (!cfg.enabled) return { ok: false, error: "Paid verification isn't available right now.", status: 409 };
  if (!input.email) return { ok: false, error: "Add an email to your account to pay.", status: 400 };
  const db = createAdminClient();
  const { data: prof } = await db.from("profiles").select("is_suspended, is_verified").eq("id", input.userId).maybeSingle();
  if ((prof as Row | null)?.is_suspended) return { ok: false, error: "This account can't be verified.", status: 403 };
  const offer = await paidVerificationOffer(input.userId);
  if (offer.lifetime) return { ok: false, error: "Your verification is already for good.", status: 409 };

  // an open checkout under 30 minutes old is reused: one intent, one payment
  const since = new Date(Date.now() - 30 * 60_000).toISOString();
  const { data: open, error: openError } = await db.from("verification_purchases").select("checkout_url").eq("user_id", input.userId).eq("status", "initiated").gte("created_at", since).not("checkout_url", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (openError && MISSING(openError.message)) return { ok: false, error: "Paid verification arrives with the next update.", status: 503 };
  if ((open as Row | null)?.checkout_url) return { ok: true, url: (open as Row).checkout_url as string, reused: true };
  // a Paystack checkout whose creation outcome was unknown is resolved before a new one on EITHER rail
  const held = await resolveHeldPaystackVerification(db, input.userId);
  if (held) return held;

  /*
    ── WHICH RAIL (owner 2026-12-11) ──────────────────────────────────────────
    Korapay only, for a member the route confirmed is in Africa: the admin's dollar price, converted by Korapay into
    the member's currency. Paystack and Flutterwave take no new payments; the rest of the world pays from the wallet.
  */
  if (!bachsEnabled()) return { ok: false, error: "Payments are unavailable right now. Try again shortly.", status: 503 };
  const out = await openBachsVerification(input, cfg);
  return out.ok ? { ok: true, url: out.value, reused: false } : { ok: false, error: out.error, status: out.status };
}

/** Longer than initialize's 15 s timeout: a younger link-less row may still be mid-request on a parallel tap. */
const HELD_INIT_GRACE_MS = 60_000;

/**
 * A Paystack verification purchase left `initiated` with no link (its initialize timed out or
 * Paystack answered 5xx) may exist at Paystack. Before any new checkout for this member it is asked
 * about by reference, never retried: paid → granted once through confirmVerificationPayment and the
 * member told; Paystack's own 4xx ("Transaction reference not found", past the grace) → it was never
 * created, closed; anything else (a 5xx, a timeout, no key) stays held. No cron reads these rows —
 * the webhook only fires for a charge — so this is where such a row resolves.
 */
async function resolveHeldPaystackVerification(db: ReturnType<typeof createAdminClient>, userId: string): Promise<StartResult | null> {
  const { data, error } = await db.from("verification_purchases").select("reference, created_at").eq("user_id", userId).eq("status", "initiated").is("checkout_url", null).order("created_at", { ascending: false }).limit(5);
  if (error) return { ok: false, error: "Payments are unavailable right now. Try again shortly.", status: 503 };
  const stillConfirming: StartResult = { ok: false, error: "Your last payment is still being confirmed. Try again in a few minutes.", status: 409 };
  // only Paystack's own references: a hosted rail's and a wallet purchase (no link by design) are never asked of Paystack
  for (const h of ((data ?? []) as Row[]).filter((r) => !hostedReference(r.reference) && !isWalletVerificationReference(r.reference))) {
    const reference = h.reference as string;
    if (!(Date.now() - Date.parse(h.created_at as string) >= HELD_INIT_GRACE_MS)) return stillConfirming;
    try {
      await verifyTransaction(reference);
    } catch (e) {
      // only Paystack's own answer proves it was never created — never a 5xx, a timeout or a missing key
      if (!paystackRefusedForSure(e)) return stillConfirming;
      await db.from("verification_purchases").update({ status: "failed", failure_source: "initialize_unknown_never_created", updated_at: new Date().toISOString() }).eq("reference", reference).eq("status", "initiated");
      continue;
    }
    const r = await confirmVerificationPayment(reference).catch(() => "pending" as const);
    if (r === "paid") return { ok: false, error: "Your payment went through — you're verified.", status: 409 };
    if (r !== "failed") return stillConfirming;
  }
  return null;
}

const verificationCallback = (reference: string) => `${SITE_URL}/account/verification?paid=${encodeURIComponent(reference)}`;

/**
 * The purchase row, written BEFORE the provider is called — through begin_verification_purchase (0276), which
 * locks the member and answers `open` when another request just started one: that one's link is handed back,
 * or the member is told it is being confirmed. Never a second checkout. Before 0276: the plain insert, as before.
 */
async function insertVerificationPurchase(row: Record<string, unknown>): Promise<RailAttempt<string> | null> {
  const db = createAdminClient();
  const begun = await db.rpc("begin_verification_purchase", {
    p_user: row.user_id, p_reference: row.reference, p_provider: row.provider ?? "paystack", p_price_cents: row.price_cents,
    p_charged_currency: row.charged_currency, p_charged_minor: row.charged_minor, p_fx_minor_per_usd: row.fx_minor_per_usd ?? null, p_period_days: row.period_days,
  });
  if (!begun.error) {
    const r = begun.data as { ok?: boolean; reason?: string; checkout_url?: string | null } | null;
    if (r?.ok) return null;
    // another request opened one a moment ago: its link, or "being confirmed" — `unknown` so no other rail is tried
    if (r?.reason === "open" && r.checkout_url) return { ok: true, value: r.checkout_url };
    return { ok: false, refusal: "unknown", status: 409, error: "Your last payment is still being confirmed. Try again in a few minutes." };
  }
  if (!MISSING(begun.error.message)) return { ok: false, refusal: "definite", status: 500, error: "Couldn't start the payment." };
  console.warn("[verification] begin_verification_purchase missing (migration 0276) — plain insert, no simultaneous-request guard");
  const { error } = await db.from("verification_purchases").insert(row);
  if (!error) return null;
  return { ok: false, refusal: "definite", status: MISSING(error.message) ? 503 : 500, error: MISSING(error.message) ? "Paid verification arrives with the next update." : "Couldn't start the payment." };
}

/** The Bachs rail (2026-12-11): naira at the live rate in Nigeria, the dollar price elsewhere in Africa. */
async function openBachsVerification(input: { userId: string; email: string; africaCountry: string }, cfg: PaidVerificationConfig): Promise<RailAttempt<string>> {
  const db = createAdminClient();
  // an earlier hosted checkout whose creation outcome was unknown is resolved first — never two at once
  const { data: held, error: heldError } = await db.from("verification_purchases").select("reference").eq("user_id", input.userId).eq("status", "initiated").in("provider", ["bachs", "korapay", "flutterwave"]).is("checkout_url", null).limit(3);
  if (heldError) return { ok: false, refusal: "definite", status: 503, error: "Payments are unavailable right now. Try again shortly." };
  for (const h of (held ?? []) as Row[]) {
    const r = await confirmVerificationPayment(h.reference as string).catch(() => "pending" as const);
    if (r !== "failed") return { ok: false, refusal: "unknown", status: 409, error: r === "paid" ? "Your payment went through — you're verified." : "Your last payment is still being confirmed. Try again in a few minutes." };
  }
  // what Bachs charges (naira at the live rate, or the dollars): the row pins it and a verified charge must match it exactly
  const charge = await bachsChargeFor(cfg.priceCents, input.africaCountry);
  if (!charge.ok) return { ok: false, refusal: "definite", status: 503, error: "Payments are unavailable right now. Try again shortly." };
  const reference = newBachsReference("verification");
  const refused = await insertVerificationPurchase({ user_id: input.userId, reference, provider: "bachs", price_cents: cfg.priceCents, charged_currency: charge.currency, charged_minor: charge.amountMinor, fx_minor_per_usd: charge.fxMinorPerUsd, period_days: cfg.periodDays });
  if (refused) return refused;
  try {
    const { url, paymentCurrency } = await createBachsCheckout({ reference, charge, email: input.email, successUrl: verificationCallback(reference), cancelUrl: verificationCallback(reference), narration: "Frenz verification" });
    await db.from("verification_purchases").update({ checkout_url: url, updated_at: new Date().toISOString() }).eq("reference", reference);
    console.info("[payments] checkout_created", { provider: "bachs", purpose: "verification", reference, paymentCurrency });
    return { ok: true, value: url };
  } catch (e) {
    const definite = bachsFailureIsDefinite(e);
    if (definite) await db.from("verification_purchases").update({ status: "failed", failure_source: "initialize_refused", updated_at: new Date().toISOString() }).eq("reference", reference);
    console.error("[verification] bachs checkout failed", { reference, definite, error: e instanceof Error ? e.name : "unknown", message: e instanceof Error ? e.message.slice(0, 200) : null });
    return { ok: false, refusal: definite ? "definite" : "unknown", status: 503, error: definite ? "Couldn't open the payment. Try again." : "We couldn't confirm the payment page opened. Try again in a few minutes." };
  }
}

/**
 * Rest of the world (2026-12-11): the blue tick paid from the Frenz Coin wallet. The purchase row is written first
 * (provider wallet, USD, the admin's price), then the coins are taken under that reference as the idempotency key, then
 * the tick is granted through the same `grantPurchase` a card payment uses. A grant that failed is retried by the
 * reconcile (lib/coin/pay-with-coins.ts) — the coins are never taken twice for one purchase.
 */
export async function startWalletVerification(input: { userId: string; /** the iPhone app: Apple-bought coins only (0362) */ inApp?: boolean }): Promise<{ ok: true } | { ok: false; status: number; error: string; reason?: string; availableCents?: number; neededCents?: number }> {
  const cfg = await getPaidVerificationConfig();
  if (!cfg.enabled) return { ok: false, error: "Paid verification isn't available right now.", status: 409 };
  const db = createAdminClient();
  const { data: prof } = await db.from("profiles").select("is_suspended").eq("id", input.userId).maybeSingle();
  if ((prof as Row | null)?.is_suspended) return { ok: false, error: "This account can't be verified.", status: 403 };
  const offer = await paidVerificationOffer(input.userId);
  if (offer.lifetime) return { ok: false, error: "Your verification is already for good.", status: 409 };
  const { payWithCoins, coinPayMessage, grantCoinPurchase } = await import("@/lib/coin/pay-with-coins");

  // a wallet purchase left open (coins taken, tick not yet granted) is finished first — never a second payment
  const { data: open } = await db.from("verification_purchases").select("reference").eq("user_id", input.userId).eq("status", "initiated").eq("provider", "wallet").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const reference = ((open as Row | null)?.reference as string | undefined) ?? `${WALLET_REF_PREFIX}${crypto.randomUUID().replace(/-/g, "")}`;
  if (!open) {
    const refused = await insertVerificationPurchase({ user_id: input.userId, reference, provider: "wallet", price_cents: cfg.priceCents, charged_currency: "USD", charged_minor: cfg.priceCents, fx_minor_per_usd: null, period_days: cfg.periodDays });
    if (refused) return { ok: false, status: refused.ok ? 409 : refused.status, error: refused.ok ? "Your last payment is still being confirmed. Try again in a few minutes." : refused.error };
  }
  const paid = await payWithCoins({ userId: input.userId, purpose: "verification", item: null, cents: cfg.priceCents, label: "Frenz verification", idem: reference, inApp: input.inApp });
  if (!paid.ok) {
    // nothing was taken: the open row is closed so a later attempt starts clean
    await db.from("verification_purchases").update({ status: "failed", failure_source: `wallet_${paid.reason}`.slice(0, 60), updated_at: new Date().toISOString() }).eq("reference", reference).eq("status", "initiated");
    return { ok: false, status: paid.reason === "insufficient" ? 402 : 409, error: coinPayMessage(paid.reason), reason: paid.reason, ...("availableCents" in paid ? { availableCents: paid.availableCents, neededCents: paid.neededCents } : {}) };
  }
  const granted = await grantCoinPurchase({ reference: paid.reference, user_id: input.userId, purpose: "verification", item_id: null, cents: cfg.priceCents, idem: reference, status: paid.status });
  return granted ? { ok: true } : { ok: false, status: 202, error: "Your payment went through. Your tick appears in a moment." };
}

async function confirmWalletVerification(reference: string, userId?: string): Promise<VerificationConfirm> {
  const { data } = await createAdminClient().from("verification_purchases").select("user_id, status").eq("reference", reference).maybeSingle();
  const row = data as Row | null;
  if (!row || (userId && row.user_id !== userId)) return "unknown";
  if (row.status === "paid") return "paid";
  if (row.status !== "initiated") return "failed";
  const { coinPurchaseByIdem, grantCoinPurchase } = await import("@/lib/coin/pay-with-coins");
  const purchase = await coinPurchaseByIdem(row.user_id as string, "verification", reference);
  // no coins were taken under it yet: still open (the tap that wrote it closes it if the payment is refused)
  if (!purchase) return "pending";
  return (await grantCoinPurchase(purchase)) ? "paid" : "pending";
}

/** The grant half of a wallet purchase — idempotent (grantPurchase only moves an `initiated` row). */
export async function grantWalletVerification(reference: string, userId: string, coinReference: string): Promise<VerificationConfirm> {
  const { data, error } = await createAdminClient().from("verification_purchases").select("user_id, status, period_days, provider").eq("reference", reference).maybeSingle();
  if (error) return "pending";
  const row = data as Row | null;
  if (!row || row.provider !== "wallet" || row.user_id !== userId) return "unknown";
  if (row.status === "paid") return "paid";
  if (row.status !== "initiated") return "failed";
  return grantPurchase(reference, row, coinReference);
}

export type VerificationConfirm = "paid" | "pending" | "failed" | "unknown";

export async function confirmVerificationPayment(reference: string, opts: { userId?: string; flutterwaveCharge?: VerifiedCharge } = {}): Promise<VerificationConfirm> {
  if (!isVerificationReference(reference)) return "unknown";
  // 2026-12-11: Korapay (`_kp_`) and Flutterwave (`_fw_`) purchases settle from our row against their own rail's record
  const hosted = hostedReference(reference);
  if (hosted) return confirmHostedVerification(reference, hosted.rail, opts);
  // a wallet purchase: the coins were taken under this reference — the grant is finished, never a provider asked
  if (isWalletVerificationReference(reference)) return confirmWalletVerification(reference, opts.userId);
  const db = createAdminClient();
  const { data, error } = await db.from("verification_purchases").select("user_id, status, created_at, charged_currency, charged_minor, period_days").eq("reference", reference).maybeSingle();
  if (error) return "pending";
  const row = data as Row | null;
  if (!row) return "unknown";
  // the return page asks for its own member's purchase only
  if (opts.userId && row.user_id !== opts.userId) return "unknown";
  if (row.status === "paid") return "paid";
  if (row.status === "failed" || row.status === "refunded") return "failed";

  let charge;
  try {
    charge = await verifyTransaction(reference);
  } catch {
    return "pending";
  }
  if (charge.metadata?.purpose !== VERIFICATION_PURPOSE || (charge.metadata?.user_id && charge.metadata.user_id !== row.user_id)) return "unknown";
  const outcome = classifyVerification(charge.status, Date.now() - Date.parse(row.created_at as string));
  if (outcome.kind === "pending") return "pending";
  if (outcome.kind === "fail") {
    await db.from("verification_purchases").update({ status: "failed", failure_source: outcome.source, updated_at: new Date().toISOString() }).eq("reference", reference).eq("status", "initiated");
    return "failed";
  }
  // 🔴 Paystack's settled numbers, never ours: the currency asked for, at least the amount asked for
  if ((charge.currency ?? "").toUpperCase() !== String(row.charged_currency).toUpperCase() || !(Number(charge.amount ?? 0) >= Number(row.charged_minor))) {
    await db.from("verification_purchases").update({ status: "failed", failure_source: "amount_mismatch", updated_at: new Date().toISOString() }).eq("reference", reference).eq("status", "initiated");
    console.error("[verification] paid amount does not match the checkout", { reference, amount: charge.amount, currency: charge.currency });
    return "failed";
  }

  return grantPurchase(reference, row, charge.id ? String(charge.id) : null);
}

/** 🔴 ONE winner: only the update that finds the purchase still `initiated` grants — shared by both rails. */
async function grantPurchase(reference: string, row: Row, providerRef: string | null): Promise<VerificationConfirm> {
  const db = createAdminClient();
  const userId = row.user_id as string;
  const offer = await paidVerificationOffer(userId);
  const now = Date.now();
  const expiresAt = paidVerificationExpiry(Number(row.period_days), offer.paidUntil, now);
  const { data: won, error: winError } = await db
    .from("verification_purchases")
    .update({ status: "paid", paid_at: new Date(now).toISOString(), expires_at: expiresAt, provider_ref: providerRef, updated_at: new Date(now).toISOString() })
    .eq("reference", reference)
    .eq("status", "initiated")
    .select("id");
  if (winError) return "pending";
  if (!won?.length) return "paid";
  await grantPaidTick(userId, reference, expiresAt);
  return "paid";
}

/**
 * A Flutterwave verification purchase (Part 2): our row (written before the checkout, with
 * provider = flutterwave), then Flutterwave's own record of OUR reference — the amount and
 * currency must match the row (`chargeMatches`). The browser's return parameters are never read.
 */
async function confirmHostedVerification(reference: string, rail: HostedRail, opts: { userId?: string; flutterwaveCharge?: VerifiedCharge }): Promise<VerificationConfirm> {
  const db = createAdminClient();
  const { data, error } = await db.from("verification_purchases").select("user_id, status, created_at, charged_currency, charged_minor, period_days, provider, checkout_url").eq("reference", reference).maybeSingle();
  if (error) return "pending";
  const row = data as Row | null;
  if (!row || row.provider !== rail) return "unknown";
  if (opts.userId && row.user_id !== opts.userId) return "unknown";
  if (row.status === "paid") return "paid";
  if (row.status === "failed" || row.status === "refunded") return "failed";

  let charge: VerifiedCharge;
  try {
    charge = opts.flutterwaveCharge && opts.flutterwaveCharge.provider === rail ? opts.flutterwaveCharge : await verifyHostedByReference(reference);
  } catch {
    return "pending";
  }
  const markFailed = (source: string) => db.from("verification_purchases").update({ status: "failed", failure_source: source, updated_at: new Date().toISOString() }).eq("reference", reference).eq("status", "initiated");
  if (charge.status === "not_found" && !row.checkout_url) {
    await markFailed("initialize_unknown_never_created");
    return "failed";
  }
  if (charge.status !== "success") {
    const words = { failed: "failed", abandoned: "abandoned", not_found: "abandoned", pending: "pending" } as const;
    const outcome = classifyVerification(words[charge.status], Date.now() - Date.parse(row.created_at as string));
    if (outcome.kind === "fail") {
      await markFailed(outcome.source);
      return "failed";
    }
    return "pending";
  }
  const match = chargeMatches(charge, { provider: rail, reference, amountMinor: Number(row.charged_minor), currency: String(row.charged_currency) });
  if (!match.ok) {
    // Part 2.1: exact only. Closed WITHOUT a tick, marked for review by kind (review_underpaid / review_overpaid / review_currency…) — an overpayment never grants
    await markFailed(`review_${match.mismatch}`);
    console.error("[verification] hosted charge does not match the checkout", { rail, reference, mismatch: match.mismatch, amount: charge.amountMinor, currency: charge.currency });
    return "failed";
  }
  return grantPurchase(reference, row, charge.externalId);
}

async function grantPaidTick(userId: string, reference: string, expiresAt: string | null): Promise<void> {
  const db = createAdminClient();
  const now = new Date().toISOString();
  const { data: prof } = await db.from("profiles").select("is_verified").eq("id", userId).maybeSingle();
  // a renewal of a tick they already hold: the period is extended (above); the record notes it
  if ((prof as Row | null)?.is_verified) {
    const { data: last } = await db.from("verification_requests").select("id").eq("user_id", userId).eq("status", "approved").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if ((last as Row | null)?.id) await recordVerificationEvent((last as Row).id as string, userId, "system", "paid_renewal", `${reference}${expiresAt ? ` until ${expiresAt}` : " for good"}`);
    return;
  }
  /*
    The verification flow (design/frenz-verification.html, owner 2026-10-28): details and a selfie first, payment last,
    THEN review. A member who filled the flow has a 'draft' application waiting for this payment: it goes to the review
    queue, and the tick comes with the reviewer's approval (approveVerification starts the paid period then). Only a
    payment with no application behind it (the older one-tap card) is a tick straight away, as before.
  */
  const { data: draft } = await db.from("verification_requests").select("id").eq("user_id", userId).eq("status", "draft").not("selfie_path", "is", null).maybeSingle();
  if ((draft as Row | null)?.id) {
    await db.from("verification_requests").update({ status: "pending", submitted_at: now, updated_at: now }).eq("id", (draft as Row).id as string).eq("status", "draft");
    await recordVerificationEvent((draft as Row).id as string, userId, "system", "paid_submitted", reference);
    return;
  }
  await db.from("verification_requests").update({ status: "withdrawn", updated_at: now }).eq("user_id", userId).in("status", ["draft", "pending", "in_review"]);
  const { data: req } = await db
    .from("verification_requests")
    .insert({ user_id: userId, status: "approved", category: "other", reviewer_id: null, reviewed_at: now, decision_reason: "Paid verification", issued_directly: true, submitted_at: now })
    .select("id")
    .maybeSingle();
  await db.from("profiles").update({ is_verified: true }).eq("id", userId);
  if ((req as Row | null)?.id) await recordVerificationEvent((req as Row).id as string, userId, "system", "paid", `${reference}${expiresAt ? ` until ${expiresAt}` : " for good"}`);
}

/**
 * The daily sweep (run by /api/cron/profile-snapshots): a PAID tick whose period ended and was not
 * renewed is taken back. Only when the member's current tick is the paid one — a later reviewed
 * approval or an admin's issue keeps it. Bounded; the rest wait for tomorrow.
 */
export async function expirePaidVerifications(limit = 500): Promise<{ expired: number }> {
  const db = createAdminClient();
  const nowIso = new Date().toISOString();
  const { data, error } = await db.from("verification_purchases").select("id, user_id").eq("status", "paid").is("expired_at", null).not("expires_at", "is", null).lt("expires_at", nowIso).limit(limit);
  if (error || !data?.length) return { expired: 0 };
  let expired = 0;
  for (const p of data as Row[]) {
    const userId = p.user_id as string;
    // still covered by another paid purchase (a renewal, or one for good)?
    const { data: live } = await db.from("verification_purchases").select("id, expires_at").eq("user_id", userId).eq("status", "paid").is("expired_at", null).neq("id", p.id as string);
    const covered = ((live ?? []) as Row[]).some((r) => r.expires_at == null || Date.parse(r.expires_at as string) > Date.now());
    await db.from("verification_purchases").update({ expired_at: nowIso, updated_at: nowIso }).eq("id", p.id as string);
    if (covered) continue;
    const { data: last } = await db.from("verification_requests").select("id, decision_reason").eq("user_id", userId).eq("status", "approved").order("created_at", { ascending: false }).limit(1).maybeSingle();
    const current = last as Row | null;
    if (current?.decision_reason !== "Paid verification") continue;
    await db.from("profiles").update({ is_verified: false }).eq("id", userId);
    await db.from("verification_requests").update({ status: "rejected", rejection_code: "expired", decision_reason: "Paid verification ended", updated_at: nowIso }).eq("id", current.id as string);
    await recordVerificationEvent(current.id as string, null, "system", "paid_expired");
    expired++;
  }
  return { expired };
}

/**
 * A refunded or disputed verification charge (the Paystack webhook): the purchase is marked refunded and,
 * unless another paid purchase still covers them, a PAID tick is taken back — the money went back, so the
 * tick does too. A tick granted by review or by an admin is never touched. Idempotent.
 */
export async function reversePaidVerification(reference: string): Promise<"reversed" | "unknown"> {
  if (!isVerificationReference(reference)) return "unknown";
  const db = createAdminClient();
  const nowIso = new Date().toISOString();
  const { data } = await db.from("verification_purchases").select("id, user_id, status").eq("reference", reference).maybeSingle();
  const row = data as Row | null;
  if (!row) return "unknown";
  if (row.status === "refunded") return "reversed";
  // read before the write: whether it had granted a tick is the status it HAD
  const wasPaid = row.status === "paid";
  const userId = row.user_id as string;
  await db.from("verification_purchases").update({ status: "refunded", expired_at: nowIso, updated_at: nowIso }).eq("id", row.id as string);
  if (!wasPaid) return "reversed";
  const { data: live } = await db.from("verification_purchases").select("expires_at").eq("user_id", userId).eq("status", "paid").is("expired_at", null);
  if (((live ?? []) as Row[]).some((r) => r.expires_at == null || Date.parse(r.expires_at as string) > Date.now())) return "reversed";
  const { data: last } = await db.from("verification_requests").select("id, decision_reason").eq("user_id", userId).eq("status", "approved").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const current = last as Row | null;
  if (current?.decision_reason === "Paid verification") {
    await db.from("profiles").update({ is_verified: false }).eq("id", userId);
    await db.from("verification_requests").update({ status: "rejected", rejection_code: "refunded", decision_reason: "Paid verification refunded", updated_at: nowIso }).eq("id", current.id as string);
    await recordVerificationEvent(current.id as string, null, "system", "paid_refunded", reference);
  }
  return "reversed";
}
