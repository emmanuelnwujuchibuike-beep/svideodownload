import "server-only";

import { markPlanCheckout, recordPlanAttempt, type OneOffPeriod, type SitePlanId } from "@/lib/ai/credits/plan-attempts";
import type { AiPlanId } from "@/lib/ai/credits/config";
import type { PaymentMarket } from "@/lib/ai/credits/wallet-config";
import { createFlutterwaveCheckout, flutterwaveFailureIsDefinite } from "@/lib/flutterwave/client";
import { FLUTTERWAVE_LOCAL_CURRENCY, flutterwaveChargeFor, localCurrencyFor } from "@/lib/payments/flutterwave-charge";
import { newFlutterwaveReference, newKorapayReference } from "@/lib/payments/references";
import { korapayChargeFor } from "@/lib/korapay/charge";
import { createKorapayCheckout, korapayFailureIsDefinite, korapayReturnUrl } from "@/lib/korapay/client";
import { korapayEnabled } from "@/lib/korapay/config";
import { SITE_URL } from "@/lib/site";
import type { RailAttempt } from "@/lib/payments/router";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Plans in NIGERIA as a one-off naira month (owner, 2026-10-24: "Plan doesn't show bank transfer and use Naira for only
 * Nigeria users" → "Nigeria: one-off naira month"). A subscription can only renew on a saved card, so Flutterwave offers
 * card alone on a payment plan; a member in Nigeria instead pays ONCE, in naira, for one month — bank transfer, USSD or
 * card — and pays again to continue. Nothing renews. Everyone else keeps the USD subscription.
 *
 * Returns null when a one-off month does not apply, and the caller opens the usual subscription checkout: not Nigeria,
 * no USD shown price to convert, naira unavailable (NGN not confirmed, no rate), or the member still has an
 * auto-renewing Flutterwave subscription (a one-off month must never sit beside one that keeps charging).
 *
 * The attempt is written BEFORE Flutterwave is called, with the naira amount, the rate and `one_off_period`; activation
 * (plan-attempts → activateOneOff…) grants one month only on a verified charge matching that row exactly.
 *
 * Ghana, Kenya, South Africa (2026-10-26): the same one-off month in GHS / KES / ZAR — their cards often refuse a dollar
 * subscription (lib/payments/flutterwave-charge.ts). Should Flutterwave refuse to OPEN a checkout in one of those
 * currencies, this answers null and the caller opens the USD subscription instead: the member is never left stuck.
 */
type Rail = RailAttempt<{ url: string; provider: "flutterwave" | "paystack" }>;

const NOT_STARTED = "Couldn't start checkout. Please try again in a moment.";
const NOT_CONFIRMED = "We couldn't confirm the payment page opened. Try again in a few minutes.";

export async function openOneOffPlanCheckout(i: {
  market: PaymentMarket | undefined;
  /** the edge's country (cf-ipcountry): Ghana, Kenya and South Africa pay in their own currency too */
  country?: string | null;
  purpose: "ai_subscription" | "site_subscription";
  userId: string;
  email: string;
  plan: AiPlanId | SitePlanId;
  /** the price members are SHOWN, in US cents (null: not a plain USD price → no one-off month) */
  shownUsdCents: number | null;
  title: string;
  callbackUrl: string;
  /** one month (default) or the 3-month bundle (Pro / Business in Nigeria, 2026-10-24) */
  period?: OneOffPeriod;
}): Promise<Rail | null> {
  const period = i.period ?? "monthly";
  const local = localCurrencyFor(i.market, i.country);
  if (!local || !i.shownUsdCents) return null;
  const table = i.purpose === "site_subscription" ? "subscriptions" : "ai_subscriptions";
  const { data } = await createAdminClient().from(table).select("provider, subscription_ref, cancel_at_period_end, status").eq("user_id", i.userId).maybeSingle();
  const row = data as { provider?: string | null; subscription_ref?: string | null; cancel_at_period_end?: boolean | null; status?: string | null } | null;
  if (row?.provider === "flutterwave" && row.subscription_ref && !row.cancel_at_period_end && row.status === "active") return null;

  const charge = await flutterwaveChargeFor(i.shownUsdCents, i.market, i.purpose, i.country);
  if (charge.currency !== local) return null;

  const reference = newFlutterwaveReference(i.purpose);
  const recorded = await recordPlanAttempt({ reference, userId: i.userId, plan: i.plan, listCents: i.shownUsdCents, listCurrency: "USD", providerAmount: charge.amountMinor, providerCurrency: charge.currency, provider: "flutterwave", purpose: i.purpose, oneOffPeriod: period, fxMinorPerUsd: charge.fxMinorPerUsd });
  if (!recorded) return { ok: false, refusal: "definite", status: 503, error: NOT_STARTED };
  try {
    // no payment plan: a plain one-off checkout, so every naira method the account has switched on is offered
    const url = await createFlutterwaveCheckout({ reference, amountMinor: charge.amountMinor, currency: charge.currency, email: i.email, redirectUrl: i.callbackUrl, title: `${i.title} — ${period === "quarterly" ? "3 months" : "1 month"}`, meta: { plan: i.plan, one_off: period } });
    await markPlanCheckout(reference, { url });
    return { ok: true, value: { url, provider: "flutterwave" } };
  } catch (e) {
    const definite = flutterwaveFailureIsDefinite(e);
    await markPlanCheckout(reference, { refused: definite });
    console.error("[plans] one-off month checkout failed", { purpose: i.purpose, currency: charge.currency, definite, error: e instanceof Error ? e.name : "unknown" });
    // a currency newer than naira refused for sure: nothing was created — the USD subscription opens instead
    if (definite && charge.currency !== FLUTTERWAVE_LOCAL_CURRENCY) return null;
    return definite ? { ok: false, refusal: "definite", status: 503, error: NOT_STARTED } : { ok: false, refusal: "unknown", status: 503, error: NOT_CONFIRMED };
  }
}

/*
 * ═══════════════════════════════════════════════════════════════════════════
 *  A PLAN MONTH ON KORAPAY (owner 2026-12-11: "monthly one-off", Africa only)
 * ═══════════════════════════════════════════════════════════════════════════
 * Korapay has no card subscriptions, so every plan bought through it is ONE month, paid once at the dollar price members
 * are shown, converted by Korapay into the member's own currency (DCC). Nothing renews: the member pays again to continue
 * (paying again while the same plan runs adds the month after it — lib/ai/credits/flutterwave-plans.ts oneOffWindow).
 * The attempt row is written BEFORE Korapay is called and pins the DOLLAR price; activation grants one month only on a
 * verified charge matching it exactly (plan-attempts.ts reconcileHostedPlanAttempt).
 *
 * Refused while the member's current plan still RENEWS on a card (Paystack / Flutterwave): a month here beside it would
 * leave the old one charging. Once that renewal is cancelled (it runs to its end), Korapay may follow.
 */
export type KorapayPlanStart = { ok: true; url: string; provider: "korapay" } | { ok: false; status: number; error: string; code?: string };

export async function openKorapayPlanMonth(i: { purpose: "ai_subscription" | "site_subscription"; userId: string; email: string; plan: AiPlanId | SitePlanId; shownUsdCents: number | null; title: string; callbackUrl: string; africaCountry: string }): Promise<KorapayPlanStart> {
  if (!korapayEnabled()) return { ok: false, status: 503, error: "Payments aren't available right now." };
  if (!i.shownUsdCents || i.shownUsdCents <= 0) return { ok: false, status: 503, error: "That plan isn't available for purchase yet.", code: "PLAN_NOT_CONFIGURED" };
  const table = i.purpose === "site_subscription" ? "subscriptions" : "ai_subscriptions";
  const { data } = await createAdminClient().from(table).select("provider, cancel_at_period_end, status").eq("user_id", i.userId).maybeSingle();
  const row = data as { provider?: string | null; cancel_at_period_end?: boolean | null; status?: string | null } | null;
  if ((row?.provider === "paystack" || row?.provider === "flutterwave") && !row.cancel_at_period_end && (row.status === "active" || row.status === "trialing")) {
    return { ok: false, status: 409, error: "Your current plan still renews automatically. Cancel its renewal first — you keep it to the end of the period you paid for.", code: "RENEWING_ELSEWHERE" };
  }
  // what Korapay charges (naira at the live rate, or the dollars): the attempt pins it and a verified charge must match it
  const charge = await korapayChargeFor(i.shownUsdCents, i.africaCountry);
  if (!charge.ok) return { ok: false, status: 503, error: "Payments aren't available right now." };
  const reference = newKorapayReference(i.purpose);
  const recorded = await recordPlanAttempt({ reference, userId: i.userId, plan: i.plan, listCents: i.shownUsdCents, listCurrency: "USD", providerAmount: charge.amountMinor, providerCurrency: charge.currency, provider: "korapay", purpose: i.purpose, oneOffPeriod: "monthly", fxMinorPerUsd: charge.fxMinorPerUsd });
  if (!recorded) return { ok: false, status: 503, error: NOT_STARTED };
  try {
    const { url, paymentCurrency } = await createKorapayCheckout({ reference, charge, email: i.email, redirectUrl: korapayReturnUrl(i.callbackUrl, reference), notificationUrl: `${SITE_URL}/api/korapay/webhook`, narration: `${i.title} — 1 month`, country: i.africaCountry, metadata: { plan: i.plan } });
    await markPlanCheckout(reference, { url });
    console.info("[payments] checkout_created", { provider: "korapay", purpose: i.purpose, userId: i.userId, reference, paymentCurrency });
    return { ok: true, url, provider: "korapay" };
  } catch (e) {
    const definite = korapayFailureIsDefinite(e);
    await markPlanCheckout(reference, { refused: definite });
    console.error("[plans] korapay month checkout failed", { purpose: i.purpose, definite, error: e instanceof Error ? e.name : "unknown", message: e instanceof Error ? e.message.slice(0, 200) : null });
    return definite ? { ok: false, status: 503, error: NOT_STARTED } : { ok: false, status: 503, error: NOT_CONFIRMED, code: "PAYMENT_CONFIRMING" };
  }
}
