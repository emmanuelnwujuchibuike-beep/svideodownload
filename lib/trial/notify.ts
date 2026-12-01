import "server-only";

import { alertEmailHtml, sendAdminAlertOnce } from "@/lib/notify";
import { sendPushToUser } from "@/lib/push/web-push";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveAdminUserIds } from "@/lib/support/chat";

import { getProTrialConfig } from "./config";
import type { ProTrialConfig, ProTrialNotifyKind } from "./config-rules";
import { formatTrialDate, formatTrialMoney, intervalLabel, subscriptionPriceLabel, type BillingInterval, type TrialMoney } from "./pro-trial";

/**
 * Admin notifications for the Pro free trial (Phase 4B foundation). Reuses what exists:
 *   · email   — Resend through sendAdminAlertOnce, to ALERT_EMAIL_TO (else ADMIN_EMAILS). No address is invented here.
 *   · once    — sendAdminAlertOnce's admin_alerts row is the dedupe lock (a webhook retry, a second sweep, the return page
 *               and the webhook together all announce an event once; a failed send rolls the lock back for a retry).
 *   · push    — every admin device (resolveAdminUserIds + sendPushToUser), sent only by the caller that won the lock.
 *   · switch  — settings.pro_trial.notify[kind] (the Pro free trial tab).
 *
 * 🔴 SAFE BY CONSTRUCTION: TrialAlertFacts has no field for an authorization code, an email token, a card number or a
 * secret, and every value is HTML-escaped (a member's display name is their own text). Never throws, never awaited on a
 * payment path — use scheduleTrialAlert.
 */
export interface TrialAlertFacts {
  trialId: string;
  userId: string | null;
  amount?: TrialMoney | null;
  reference?: string | null;
  endsAt?: string | null;
  reason?: string | null;
  cardLast4?: string | null;
  cardBrand?: string | null;
  /** extra dedupe key part — e.g. an invoice id for a renewal failure, a day for a suspicious-activity alert */
  dedupeSuffix?: string | null;
  /** short human note, e.g. "3 failed attempts in 24 hours" */
  detail?: string | null;
}

const TITLE: Record<ProTrialNotifyKind, string> = {
  activated: "Pro trial activated",
  verification_failed: "Pro trial card check failed",
  cancelled: "Pro trial cancelled",
  expired: "Pro trial expired without conversion",
  converted: "Pro trial converted to paid Pro",
  conversion_failed: "Pro trial: first subscription charge failed or needs the member",
  renewal_failed: "Pro renewal failed (converted trial)",
  suspicious: "Suspicious Pro trial attempts (alert only)",
  chargeback: "Pro trial chargeback — review required",
};

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** The once-only key for an event (exported for tests). */
export function trialAlertKey(kind: ProTrialNotifyKind, f: Pick<TrialAlertFacts, "trialId" | "dedupeSuffix">): string {
  return `pro_trial:${kind}:${f.trialId}${f.dedupeSuffix ? `:${f.dedupeSuffix}` : ""}`.slice(0, 200);
}

/** The rows an alert shows — whitelisted fields only, escaped. Exported for tests. */
export function trialAlertRows(f: TrialAlertFacts, member: string): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [{ label: "Member", value: member }];
  if (f.amount) rows.push({ label: "Amount", value: formatTrialMoney(f.amount) });
  if (f.endsAt) rows.push({ label: "Trial ends (UTC)", value: formatTrialDate(f.endsAt, "UTC") });
  if (f.cardBrand || f.cardLast4) rows.push({ label: "Card", value: [f.cardBrand, f.cardLast4 ? `•••• ${f.cardLast4}` : null].filter(Boolean).join(" ") });
  if (f.reason) rows.push({ label: "Reason", value: f.reason });
  if (f.detail) rows.push({ label: "Detail", value: f.detail });
  if (f.reference) rows.push({ label: "Reference", value: f.reference });
  rows.push({ label: "Trial", value: f.trialId });
  return rows.map((r) => ({ label: escapeHtml(r.label), value: escapeHtml(r.value.slice(0, 300)) }));
}

async function memberLabel(userId: string | null): Promise<string> {
  if (!userId) return "A member";
  try {
    const { data } = await createAdminClient().from("profiles").select("handle, display_name").eq("id", userId).maybeSingle();
    const p = data as { handle?: string | null; display_name?: string | null } | null;
    return [p?.display_name, p?.handle ? `@${p.handle}` : null].filter(Boolean).join(" · ") || "A member";
  } catch {
    return "A member";
  }
}

export type TrialAlertOutcome = "sent" | "duplicate" | "rejected" | "disabled" | "off";

export async function notifyTrialAdmins(kind: ProTrialNotifyKind, facts: TrialAlertFacts, config?: ProTrialConfig): Promise<TrialAlertOutcome> {
  try {
    const cfg = config ?? (await getProTrialConfig());
    if (!cfg.notify[kind]) return "off";
    const member = await memberLabel(facts.userId);
    const title = TITLE[kind];
    const outcome = await sendAdminAlertOnce(
      trialAlertKey(kind, facts),
      `pro_trial_${kind}`,
      title,
      alertEmailHtml({ heading: escapeHtml(title), intro: escapeHtml(`${member}. ${facts.detail ?? ""}`.trim()), rows: trialAlertRows(facts, member), footnote: "Sent once per event. Card credentials are never included." }),
    );
    if (outcome === "sent") {
      const admins = await resolveAdminUserIds().catch(() => [] as string[]);
      await Promise.allSettled(admins.map((id) => sendPushToUser(id, { title, body: `${member}${facts.reason ? ` · ${facts.reason}` : ""}`.slice(0, 180), url: "/admin#pricing", tag: trialAlertKey(kind, facts) })));
    }
    return outcome;
  } catch {
    return "rejected";
  }
}

/**
 * Fire-and-forget for request paths: after the response when inside a request (next/server after), straight away
 * otherwise. A payment or a database transaction never waits for, or fails because of, an email.
 */
export function scheduleTrialAlert(kind: ProTrialNotifyKind, facts: TrialAlertFacts): void {
  const send = () => notifyTrialAdmins(kind, facts).then(() => undefined, () => undefined);
  void import("next/server")
    .then(({ after }) => {
      try {
        after(send);
      } catch {
        void send();
      }
    })
    .catch(() => void send());
}

/**
 * The member reminder ~24 hours before the first Pro charge (owner D8) — PREPARED ONLY in Phase 4B, nothing sends it.
 * Discloses the actual amount, currency, interval and date, and never promises the charge will go through without the
 * member: some cards ask for an OTP or a 3-D Secure check.
 */
export function buildTrialReminder(t: { planName: string; chargeAt: string; subscription: TrialMoney; interval: BillingInterval; timeZone?: string }): { subject: string; lines: string[] } {
  const price = subscriptionPriceLabel({ subscription: t.subscription, interval: t.interval });
  return {
    subject: `Your ${t.planName} trial ends tomorrow`,
    lines: [
      `Your free ${t.planName} trial ends on ${formatTrialDate(t.chargeAt, t.timeZone)}.`,
      `On that date we will try to charge ${formatTrialMoney(t.subscription)} to the card you verified, then ${price} (${intervalLabel(t.interval).toLowerCase()}) until you cancel.`,
      "Some banks ask you to approve a charge with a one-time code or a 3-D Secure check. If yours does, the charge may not go through on its own and we will email you to finish it.",
      "Don't want to continue? Cancel in Account → Plan before then. You keep Pro until the trial ends.",
    ],
  };
}
