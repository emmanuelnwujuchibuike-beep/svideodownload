import "server-only";

import { emailMember } from "@/lib/email/member-email";
import { sendSmartPush } from "@/lib/notifications/smart-delivery";
import { categoryForType } from "@/lib/social/notifications";

import { buildTrialReminder } from "./notify";
import { formatTrialDate, formatTrialMoney, subscriptionPriceLabel, type BillingInterval, type TrialMoney } from "./pro-trial";

/*
  What the MEMBER is told about their trial's billing (owner 2026-12-01): the day before the automatic charge, when Pro
  starts and they were charged, and when their card could not be charged. Email (transactional — always sent, it is
  about money they agreed to) and a push. Never on the money path: called after the fact, never throws, never awaited
  by a payment decision. No card or authorization detail is ever included.
*/

const PLAN_URL = "/account/plan";

async function tell(userId: string, m: { subject: string; heading: string; intro: string; body?: string; push: string; tag: string; priority: "medium" | "low" }): Promise<void> {
  await Promise.allSettled([
    emailMember(userId, { subject: m.subject, heading: m.heading, intro: m.intro, body: m.body, ctaLabel: "Open my plan", ctaPath: PLAN_URL }, "pro_trial_billing"),
    sendSmartPush(userId, { title: m.heading, body: m.push, genericBody: "An update about your Pro plan", url: PLAN_URL, tag: m.tag }, m.priority, categoryForType("renewal_reminder"), { type: "renewal_reminder", actorId: null }),
  ]);
}

/** The day before the charge: the exact amount, date and how to cancel. */
export async function remindTrialCharge(userId: string, trialId: string, t: { chargeAt: string; price: TrialMoney; interval: BillingInterval }): Promise<void> {
  const r = buildTrialReminder({ planName: "Pro", chargeAt: t.chargeAt, subscription: t.price, interval: t.interval });
  await tell(userId, {
    subject: r.subject,
    heading: r.subject,
    intro: r.lines[0]!,
    body: r.lines.slice(1).join("\n\n"),
    push: `On ${formatTrialDate(t.chargeAt)} your card is charged ${formatTrialMoney(t.price)} for Pro. Cancel in Account → Plan before then if you don't want it.`,
    tag: `pro-trial-reminder:${trialId}`,
    priority: "medium",
  }).catch(() => undefined);
}

/** The automatic charge went through: Pro continues. */
export async function tellTrialConverted(userId: string, trialId: string, t: { amount: TrialMoney; interval: BillingInterval; periodEnd: string }): Promise<void> {
  const price = subscriptionPriceLabel({ subscription: t.amount, interval: t.interval });
  await tell(userId, {
    subject: "Your Pro subscription has started",
    heading: "You're on Pro",
    intro: `Your free trial ended and your card was charged ${formatTrialMoney(t.amount)}. Pro continues at ${price} until you cancel.`,
    body: `Your next payment is on ${formatTrialDate(t.periodEnd)}. You can cancel anytime in Account → Plan.`,
    push: `Your card was charged ${formatTrialMoney(t.amount)}. Pro continues at ${price}.`,
    tag: `pro-trial-converted:${trialId}`,
    priority: "low",
  }).catch(() => undefined);
}

/** The card could not be charged (declined, or the bank wanted the member to approve it): Pro ended with the trial. */
export async function tellTrialChargeFailed(userId: string, trialId: string, needsMember: boolean): Promise<void> {
  await tell(userId, {
    subject: "We couldn't charge your card for Pro",
    heading: "Your Pro trial has ended",
    intro: needsMember
      ? "Your bank asked you to approve the Pro payment, so it could not go through on its own."
      : "Your card was declined when your free trial ended, so you are on the Free plan for now.",
    // 0345: a declined card is tried again every 6 hours for 7 days — paid, and Pro comes back by itself
    body: needsMember ? "You can subscribe to Pro anytime from the Pricing page." : "We'll try your card again over the next 7 days. Once it goes through, Pro comes back by itself. You can also subscribe from the Pricing page.",
    push: needsMember ? "Your bank needs you to approve the Pro payment. Subscribe again from Pricing." : "Your card was declined, so you're on Free. We'll try it again over the next 7 days.",
    tag: `pro-trial-failed:${trialId}`,
    priority: "medium",
  }).catch(() => undefined);
}
