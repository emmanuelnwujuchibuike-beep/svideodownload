import { after } from "next/server";

import { welcomeSitePlan } from "@/lib/ai/credits/plan-welcome";
import { trackEvent } from "@/lib/analytics/events";
import { emit } from "@/lib/platform/event-bus";
import { createAdminClient } from "@/lib/supabase/admin";

import { planForPlanCode, type PaystackEventData } from "./paystack";

/**
 * Maps a Paystack webhook event onto our `subscriptions` row (service role).
 * Resolves the user via transaction metadata, then email, then existing refs.
 */
export async function syncPaystackEvent(
  eventType: string,
  data: PaystackEventData,
): Promise<void> {
  const supabase = createAdminClient();

  let userId: string | null = data.metadata?.user_id ?? null;

  const email = data.customer?.email ?? null;
  if (!userId && email) {
    const { data: prof } = await supabase
      .from("profiles")
      .select("id")
      .ilike("email", email)
      .maybeSingle();
    userId = (prof?.id as string) ?? null;
  }
  if (!userId && data.customer?.customer_code) {
    const { data: row } = await supabase
      .from("subscriptions")
      .select("user_id")
      .eq("customer_ref", data.customer.customer_code)
      .maybeSingle();
    userId = (row?.user_id as string) ?? null;
  }
  if (!userId && data.subscription_code) {
    const { data: row } = await supabase
      .from("subscriptions")
      .select("user_id")
      .eq("subscription_ref", data.subscription_code)
      .maybeSingle();
    userId = (row?.user_id as string) ?? null;
  }
  if (!userId) return;

  const plan = await planForPlanCode(data.plan?.plan_code);
  let status: "active" | "canceled" | "past_due" = "active";
  let cancelAtEnd = false;
  let effectivePlan = plan;

  // what the member holds now — its paid-through date decides whether a "disable" may end the plan today
  const { data: heldRow } = await supabase.from("subscriptions").select("plan, current_period_end").eq("user_id", userId).maybeSingle();
  const held = heldRow as { plan?: string | null; current_period_end?: string | null } | null;
  const heldEnd = held?.current_period_end ? Date.parse(held.current_period_end) : NaN;
  const paidThroughFuture = Number.isFinite(heldEnd) && heldEnd > Date.now() && !!held?.plan && held.plan !== "free";

  switch (eventType) {
    case "subscription.disable":
      /*
        🔴 A DISABLED SUBSCRIPTION IS NOT A REFUND (owner, 2026-11-28: "pro users go out of pro in just few days").
        Paystack disables a subscription it cannot charge again — every Pro paid by bank transfer or USSD, whose
        authorization is not reusable — days after the member PAID for the month. This used to drop them to Free on the
        spot. While the paid period is still running, the plan stays and simply ends at that date (cancel at period end).
      */
      if (paidThroughFuture) {
        cancelAtEnd = true;
        effectivePlan = held!.plan as typeof effectivePlan;
      } else {
        status = "canceled";
        effectivePlan = "free";
      }
      break;
    case "subscription.not_renew":
      cancelAtEnd = true; // stays active until period end
      break;
    case "invoice.payment_failed":
      status = "past_due";
      break;
    default: // charge.success | subscription.create | invoice.update
      status = "active";
  }

  // Don't downgrade on an active event whose payload didn't carry a plan code
  // (e.g. some charge.success events): keep the user's current plan instead.
  if (status !== "canceled" && effectivePlan === "free") {
    const { data: existing } = await supabase
      .from("subscriptions")
      .select("plan")
      .eq("user_id", userId)
      .maybeSingle();
    if (existing?.plan && existing.plan !== "free") {
      effectivePlan = existing.plan as typeof effectivePlan;
    }
  }

  const patch: Record<string, unknown> = {
    user_id: userId,
    plan: effectivePlan,
    status,
    provider: "paystack",
    cancel_at_period_end: cancelAtEnd,
    updated_at: new Date().toISOString(),
  };
  if (data.customer?.customer_code) patch.customer_ref = data.customer.customer_code;
  if (data.subscription_code) patch.subscription_ref = data.subscription_code;
  if (data.email_token) patch.email_token = data.email_token;
  if (data.next_payment_date) {
    patch.current_period_end = new Date(data.next_payment_date).toISOString();
  } else if (eventType === "charge.success" && effectivePlan !== "free") {
    /*
      A paid month with no next-payment date (a transfer / USSD payment carries none): the period is one month from the
      payment, never shortened below what the member already holds — so every Paystack Pro has a real paid-through date.
    */
    const paid = data.paid_at ? Date.parse(data.paid_at) : Date.now();
    const end = new Date(Number.isFinite(paid) ? paid : Date.now());
    end.setUTCMonth(end.getUTCMonth() + 1);
    patch.current_period_end = new Date(Math.max(end.getTime(), Number.isFinite(heldEnd) ? heldEnd : 0)).toISOString();
  }

  await supabase.from("subscriptions").upsert(patch, { onConflict: "user_id" });

  /*
    A PAID Pro / Business charge — the first month and every renewal — is announced to the admins (owner, 2026-11-30:
    "admin no longer receive email or push when a user subscribe"). The 0218 alert trigger only sees attempt rows, and a
    Paystack plan checkout writes none. Only when the charge's OWN plan code names the plan (never a charge that merely
    found an existing Pro row); keyed by the charge reference, so the webhook and the return page announce it once.
  */
  if (eventType === "charge.success" && status === "active" && (plan === "pro" || plan === "business") && data.reference && Number(data.amount) > 0) {
    const { queueFundingAlert } = await import("@/lib/admin/funding-alerts");
    await queueFundingAlert({ reference: data.reference, userId, purpose: "site_subscription", amountMinor: Number(data.amount), currency: data.currency ?? "NGN", provider: "paystack", itemId: plan });
  }

  /*
    🔴 BILLING MUST NEVER DEMOTE AN ADMINISTRATOR.

    `profiles.role` is doing two jobs in this schema — plan tier ('user'/'pro')
    AND privilege ('admin') — so this line, which is only trying to record a
    subscription outcome, used to overwrite an administrator's grant with 'user'
    the moment any webhook fired for their own account. That is why zero rows in
    production currently hold `role = 'admin'` and why ADMIN_EMAILS became the
    de-facto grant path: the role kept being wiped by billing.

    `.neq("role", "admin")` scopes the write so an admin row is left alone. The
    subscription itself is still recorded in `subscriptions` above — which is
    where entitlements are actually read from — so an administrator with a paid
    plan keeps both facts, just not conflated in one column.

    Migration 0136 enforces the same rule with a trigger, so a future writer
    that forgets this clause still cannot demote an admin. Both, deliberately:
    this makes the intent obvious at the call site, the trigger makes it true.
  */
  await supabase
    .from("profiles")
    .update({ role: status !== "canceled" && effectivePlan !== "free" ? "pro" : "user" })
    .eq("id", userId)
    .neq("role", "admin");

  trackEvent(status === "canceled" ? "subscribe_cancel" : "subscribe", {
    userId,
    metadata: { plan: effectivePlan, status, provider: "paystack" },
  });

  // Domain event (in-process, fire-and-forget) for an activation.
  if (status !== "canceled" && effectivePlan !== "free") {
    emit("subscription.activated", { userId, plan: effectivePlan });
    // the celebration push, once per plan (owner 2026-10-07: the welcome on ALL plans) — lib/ai/credits/plan-welcome.ts
    if (status === "active" && (effectivePlan === "pro" || effectivePlan === "business")) {
      const welcomed = effectivePlan;
      const uid = userId;
      after(() => welcomeSitePlan(uid, welcomed));
    }
  }
}
