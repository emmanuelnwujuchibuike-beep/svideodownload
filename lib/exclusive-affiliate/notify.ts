import "server-only";

import { emailMember } from "@/lib/email/member-email";
import { alertEmailHtml, sendAdminEmail } from "@/lib/notify";
import { SITE_URL } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Exclusive affiliate programme emails (spec B): a new application to the configured admin address(es)
 * (ALERT_EMAIL_TO / ADMIN_EMAILS, through the existing sendAdminEmail), and every decision to the member through the
 * existing member email (transactional kind `exclusive_affiliate_status`). Both are sent after the response and never
 * throw: a failed email never undoes an application or a decision.
 */

type Row = Record<string, unknown>;
// alertEmailHtml puts values in as HTML: everything a member typed is escaped first
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

export async function notifyAdminsOfApplication(userId: string): Promise<void> {
  try {
    const db = createAdminClient();
    const [p, a] = await Promise.all([
      db.from("profiles").select("handle, display_name").eq("id", userId).maybeSingle(),
      db.from("exclusive_affiliates").select("promo_channels, audience, pitch, applications").eq("user_id", userId).maybeSingle(),
    ]);
    const prof = (p.data ?? {}) as Row;
    const app = (a.data ?? {}) as Row;
    const who = prof.handle ? `@${esc(prof.handle)}` : "A member";
    await sendAdminEmail(
      `New Exclusive affiliate application — ${who}`,
      alertEmailHtml({
        heading: "New Exclusive affiliate application",
        intro: `${who} applied to the Exclusive affiliate programme. Review it in Admin → Exclusive affiliates.`,
        rows: [
          { label: "Member", value: `${esc(prof.display_name)} ${who}`.trim() },
          { label: "Where they'll share", value: esc(String(app.promo_channels ?? "—").slice(0, 300)) },
          { label: "Audience", value: esc(String(app.audience ?? "—").slice(0, 120)) },
          { label: "Why", value: esc(String(app.pitch ?? "—").slice(0, 600)) },
          { label: "Application", value: `#${Number(app.applications ?? 1)}` },
        ],
        footnote: `Review it at ${SITE_URL}/admin (Monetization → Exclusive affiliates).`,
      }),
    );
  } catch (e) {
    console.warn("[xaff] admin application email failed", { error: String(e).slice(0, 160) });
  }
}

const DECISION_COPY: Record<"approve" | "reject" | "suspend" | "reactivate", { subject: string; heading: string; intro: string }> = {
  approve: { subject: "You're an Exclusive affiliate", heading: "You're in", intro: "Your Exclusive affiliate application was approved. Your referral link is ready — share it and earn a commission on every new subscriber it brings." },
  reject: { subject: "Your Exclusive affiliate application", heading: "Application not approved", intro: "Your Exclusive affiliate application wasn't approved this time." },
  suspend: { subject: "Your Exclusive affiliate account is paused", heading: "Affiliate account paused", intro: "Your Exclusive affiliate account has been paused. Your links don't track new visits while it is paused." },
  reactivate: { subject: "Your Exclusive affiliate account is active again", heading: "You're active again", intro: "Your Exclusive affiliate account is active again. Your referral links track new visits." },
};

export async function notifyMemberOfDecision(userId: string, action: keyof typeof DECISION_COPY, reason: string | null): Promise<void> {
  const copy = DECISION_COPY[action];
  try {
    const body = reason && (action === "reject" || action === "suspend") ? `Reason: ${reason}` : undefined;
    await emailMember(userId, { subject: copy.subject, heading: copy.heading, intro: copy.intro, body, ctaLabel: "Open the affiliate programme", ctaPath: "/exclusive/affiliate" }, "exclusive_affiliate_status");
  } catch (e) {
    console.warn("[xaff] member decision email failed", { error: String(e).slice(0, 160) });
  }
}
