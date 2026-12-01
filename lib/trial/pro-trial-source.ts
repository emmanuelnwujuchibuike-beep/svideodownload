import "server-only";

import type { PricingTier } from "@/lib/monetization/pricing";
import { displayPriceUsdCents } from "@/lib/payments/plan-compat";

import { intervalFromPeriod, type BillingInterval, type ProTrialOffer, type ProTrialStatus, type TrialMoney } from "./pro-trial";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  🔌 PHASE 4 INTEGRATION BOUNDARY — where the trial screens get their data
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Phase 2 built the screens; nothing behind them exists yet: no ₦200 charge, no reusable-authorization check, no
 * Paystack subscription with a start date, no trial table, no admin setting. So both readers answer null, and
 * every screen that depends on them draws nothing: the pricing card, the checkout and the account page behave
 * exactly as before, and no member is offered a trial that cannot be completed.
 *
 * Phase 4 (ENGINE) replaces the two bodies below. It must:
 *   · getProTrialOffer — return an offer ONLY when the trial is enabled (settings) AND this member's payment route
 *     can really do it: Paystack, a card, a reusable authorization, and the existing Pro plan's own amount, currency
 *     and interval (read from the plan, never the /pricing display price). Never inferred from the country alone.
 *     It reaches members through the existing /api/payments/options read (PaymentOptionsView.proTrial), one request,
 *     no new one.
 *   · getProTrialStatus — the member's trial with endsAt = startedAt + the CURRENT duration (admin changes apply to
 *     running trials), and its state: active, cancelled (access kept to endsAt), expired, converted, payment_failed.
 * Entitlement stays in lib/monetization/plan.ts; nothing here grants Pro.
 */
export async function getProTrialOffer(userId: string, market: string): Promise<ProTrialOffer | null> {
  // Phase 4C: the engine decides — null for everybody outside the owner-only pilot allowlist (the global switch is locked)
  const { getTrialOfferFor } = await import("./engine");
  return getTrialOfferFor(userId, market).catch(() => null);
}

export async function getProTrialStatus(userId: string): Promise<ProTrialStatus | null> {
  // no query at all while neither the trial nor the pilot is on (lib/trial/engine.ts getTrialStatusFor)
  const { getTrialStatusFor } = await import("./engine");
  return getTrialStatusFor(userId).catch(() => null);
}

/**
 * Admin preview only: the configured Pro plan as Admin → Plans & pricing holds it (name, the shown price read as an
 * amount, the interval its period names). Used to draw the member screens in the Pro free trial tab with the REAL
 * configured price, clearly labelled a preview. A price that is not a plain amount gives null, and the preview says so.
 */
export function trialPreviewPlan(pro: Pick<PricingTier, "name" | "price" | "period">): { planName: string; subscription: TrialMoney | null; interval: BillingInterval | null; display: string } {
  const cents = displayPriceUsdCents(pro.price);
  return {
    planName: pro.name || "Pro",
    subscription: cents === null ? null : { amountMinor: cents, currency: "USD" },
    interval: intervalFromPeriod(pro.period),
    display: `${pro.price}${pro.period}`,
  };
}
