import { createAdminClient } from "@/lib/supabase/admin";

import { claimProviderEventStrict, markProviderEvent } from "@/lib/payments/events";

import { createSubscriptionOnAuthorization, planCodeForPlan, planFacts, planForPlanCode, SITE_PLAN_PURPOSE, verifiedPlanCode, verifyTransaction, type PaystackVerifiedCharge } from "./paystack";
import { syncPaystackEvent } from "./sync";

/*
  🔴 A PAID PRO / BUSINESS PLAN ON PAYSTACK MUST ALWAYS ACTIVATE (owner, 2026-11-28: "someone made a business plan, I
  received the alert on my Paystack but the user wasn't upgraded, I had to manually upgrade him").

  The site plan was the one Paystack purchase activated ONLY by the webhook, and the webhook only upgraded when the
  event carried the plan code (lib/paystack/sync.ts: no code → "free" → the member's old plan kept). The AI plans and
  every top-up also confirm the charge when the member comes back; the site plan did not. Now both paths ask Paystack
  itself about the reference:
    · the member's return to /account (?reference=…) — app/(app)/account/page.tsx
    · a webhook charge.success whose plan code is missing — lib/paystack/sync.ts
  The return URL and the event body prove nothing: the charge is READ FROM PAYSTACK, must be a success, must belong to
  this member (our own metadata), and the plan comes from Paystack's plan code — or, when Paystack left it out, from
  our checkout's metadata, and then only when the settled amount is at least that plan's own Paystack price.
*/

type SitePlan = "pro" | "business";

/** The site plan a verified charge paid for, or null. */
export async function sitePlanOfCharge(charge: PaystackVerifiedCharge): Promise<SitePlan | null> {
  const byCode = await planForPlanCode(verifiedPlanCode(charge));
  if (byCode === "pro" || byCode === "business") return byCode;
  const meta = (charge.metadata ?? {}) as { purpose?: string; site_plan?: string };
  if (meta.purpose !== SITE_PLAN_PURPOSE) return null;
  const plan: SitePlan | null = meta.site_plan === "business" ? "business" : meta.site_plan === "pro" ? "pro" : null;
  if (!plan) return null;
  const code = await planCodeForPlan(plan);
  const facts = code ? await planFacts(code) : null;
  const paid = Number(charge.amount);
  if (!facts || !Number.isFinite(paid) || paid < facts.amount) return null;
  if (facts.currency && charge.currency && facts.currency.toUpperCase() !== charge.currency.toUpperCase()) return null;
  return plan;
}

export type SitePlanActivation = { ok: true; plan: SitePlan; already: boolean } | { ok: false; reason: string };

/**
 * Confirm a Paystack site-plan charge by its reference and activate the plan. `userId` = the signed-in member on the
 * return page (the charge must be theirs); null from the webhook, where the charge's own metadata names the member.
 * Idempotent: a member already on this plan and active is left exactly as they are.
 */
export async function activateSitePlanFromReference(reference: string, userId: string | null): Promise<SitePlanActivation> {
  const charge = await verifyTransaction(reference);
  if (charge.status !== "success") return { ok: false, reason: `charge is ${charge.status ?? "unknown"}` };
  const owner = charge.metadata?.user_id ?? null;
  if (!owner) return { ok: false, reason: "charge names no member" };
  if (userId && owner !== userId) return { ok: false, reason: "charge belongs to another account" };
  const plan = await sitePlanOfCharge(charge);
  if (!plan) return { ok: false, reason: "not a site plan charge at its price" };

  const { data: row } = await createAdminClient().from("subscriptions").select("plan, status").eq("user_id", owner).maybeSingle();
  const current = row as { plan?: string | null; status?: string | null } | null;
  if (current?.plan === plan && (current.status === "active" || current.status === "trialing")) return { ok: true, plan, already: true };

  const code = await planCodeForPlan(plan);
  await syncPaystackEvent("charge.success", {
    reference,
    // the verified charge's own amount and currency — the admin alert announces what Paystack settled
    amount: charge.amount,
    currency: charge.currency,
    metadata: { user_id: owner },
    customer: charge.customer ? { email: charge.customer.email, customer_code: charge.customer.customer_code } : undefined,
    plan: code ? { plan_code: code } : undefined,
  });
  // a charge with no plan attached (every payment method, owner 2026-12-01): set up renewals, or end the paid period
  if (!verifiedPlanCode(charge) && code) await settleOneOffRenewal(reference, charge, owner, code);
  return { ok: true, plan, already: false };
}

/*
  After a Pro / Business charge that had NO Paystack plan attached (so the checkout could offer every method):
    · paid with a method Paystack can charge again (a card, Google Pay) → a Paystack subscription on that same method and
      plan, its first renewal at the end of the paid period — every later month runs through the normal renewal sync;
    · anything else (Apple Pay, a bank transfer, USSD) → the paid period ends on its date (cancel at period end), never
      Pro for free; the member renews when they choose.
  Once per charge (the webhook and the return page can both get here): a strict claim on the payment-event log.
*/
async function settleOneOffRenewal(reference: string, charge: PaystackVerifiedCharge, owner: string, planCode: string): Promise<void> {
  const key = `site_plan_renewal:${reference}`;
  const claim = await claimProviderEventStrict("paystack", key, "site_plan_renewal", reference);
  if (claim !== "new" && claim !== "retry") return;
  const db = createAdminClient();
  const { data: row } = await db.from("subscriptions").select("current_period_end").eq("user_id", owner).eq("provider", "paystack").maybeSingle();
  const periodEnd = (row as { current_period_end?: string | null } | null)?.current_period_end ?? null;
  const auth = charge.authorization;
  const customer = charge.customer?.customer_code ?? charge.customer?.email ?? null;
  let outcome = "ends_at_period_end";
  if (auth?.reusable && auth.authorization_code && customer && periodEnd) {
    const sub = await createSubscriptionOnAuthorization({ customer, planCode, authorizationCode: auth.authorization_code, startDate: periodEnd });
    if (sub) {
      await db
        .from("subscriptions")
        .update({ subscription_ref: sub.subscriptionCode, ...(sub.emailToken ? { email_token: sub.emailToken } : {}), cancel_at_period_end: false, updated_at: new Date().toISOString() })
        .eq("user_id", owner)
        .eq("provider", "paystack");
      outcome = "renews";
    }
  }
  if (outcome !== "renews") {
    await db.from("subscriptions").update({ cancel_at_period_end: true, updated_at: new Date().toISOString() }).eq("user_id", owner).eq("provider", "paystack");
  }
  await markProviderEvent("paystack", key, outcome);
}

/** The reference Paystack appends to the callback URL (`reference`, or the older `trxref`), when it looks like one. */
export function returnReference(params: { reference?: string | string[]; trxref?: string | string[] }): string | null {
  const raw = [params.reference, params.trxref].map((v) => (Array.isArray(v) ? v[0] : v)).find((v) => typeof v === "string" && v.trim());
  const ref = raw?.trim() ?? "";
  return /^[A-Za-z0-9_.-]{6,120}$/.test(ref) ? ref : null;
}
