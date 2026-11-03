/**
 * The engagement engine's audience policy — the owner's decisions of 2026-11-03, in one place, read by both the
 * email gate (lib/email/consent.ts) and the campaign planner (segments.ts). Pure.
 *
 * D1 — MARKETING EMAIL FOR MEMBERS WHO NEVER ANSWERED: allowed until they opt out.
 *   An explicit no (notification_settings.marketing_email = false) ALWAYS blocks it, and so do the global
 *   optional-email switch and the one-click unsubscribe.
 *   ⚠️ This is an opt-OUT default, NOT explicit opt-in. Under GDPR / the NDPA a default that sends before the
 *   member has chosen is generally not valid consent for marketing email — the owner has noted that it
 *   REQUIRES LEGAL REVIEW. `MARKETING_UNANSWERED_ALLOWED = false` makes it explicit opt-in (only an explicit
 *   yes sends): one line, no migration — 0322 keeps "never answered" (NULL) apart from "no" (false).
 *
 * D2 — AGE: only members the age check (0261) CONFIRMS are adults receive marketing. Unknown age and known
 *   minors are both excluded. Chat reminders are social notifications and are NOT subject to this.
 */

export const MARKETING_UNANSWERED_ALLOWED: boolean = true;

/** What a settings toggle shows for a member who never answered — always the policy, so the screen never says "off" while email is sent. */
export const MARKETING_PROMPT_DEFAULT: boolean = MARKETING_UNANSWERED_ALLOWED;

/** D2: "exclude" — unknown age is left out of marketing; only a confirmed adult qualifies. */
export const UNKNOWN_AGE_POLICY: "include" | "exclude" = "exclude";

/** D1 as one rule: an explicit false blocks, an explicit true allows, anything else (never answered) follows the policy. */
export function marketingAnswerAllows(answer: unknown, unansweredAllowed: boolean = MARKETING_UNANSWERED_ALLOWED): boolean {
  if (answer === false) return false;
  if (answer === true) return true;
  return unansweredAllowed;
}
