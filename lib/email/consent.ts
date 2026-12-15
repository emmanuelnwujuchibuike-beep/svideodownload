import "server-only";

import { createHash, createHmac } from "node:crypto";

import { SITE_URL } from "@/lib/site";
import { TOKEN_RE } from "@/lib/email/token-format";
import { MARKETING_PROMPT_DEFAULT, MARKETING_UNANSWERED_ALLOWED, marketingAnswerAllows } from "@/lib/notifications/campaigns/policy";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Email consent (Frenzsave Part 11, migration 0253): one global switch for OPTIONAL product email,
 * checked at send time, and a one-click unsubscribe that needs no sign-in.
 *
 * ── Every email this app sends, classified ──────────────────────────────────
 * OPTIONAL — the member could live without it; the global switch silences it:
 *   exclusive_announcement     a creator posted an announcement for subscribers (Part 6 fan-out)
 *   exclusive_private_post     a creator posted a private post (fan-out, and the older private-notify path)
 *   creator_new_subscriber     "X subscribed to your content" to the creator (the in-app row and the
 *                              earnings are unaffected — the email is a courtesy copy)
 *   creator_new_member         "X joined your community"
 *   subscription_renewal       "renew soon" / "your access ended" reminders. 🟡 REVIEW: they concern
 *                              something the member paid for, but every subscription is a one-off
 *                              payment that never auto-renews, the reminder's job is to sell the next
 *                              period, and the same facts are in-app and on /account/subscriptions —
 *                              so they are treated as optional, the safer reading.
 *   ad_slot_waitlist           "an ad slot is open — create your campaign": the member asked for it,
 *                              but it is an invitation to buy, not a record of anything they did.
 *   new_message                a chat message waiting for them (0262): at most one per unread batch,
 *                              never while they are in the chat, and switchable off in the chat once
 *                              they have push (lib/social/message-email.ts).
 *
 * TRANSACTIONAL — the record of something the member did or that happened to their money or
 * account; not silenced:
 *   credits_received           credits another member sent them (wallet transfer)
 *   withdrawal_decision        approval / refusal of a withdrawal application
 *   withdrawal_update          a withdrawal's status changed (paid, failed, rejected)
 *   ai_video_ready             🟡 REVIEW: the result of a paid job they started is ready and kept for a
 *                              limited time; treated as service notice (transactional). The owner can
 *                              move it to optional by changing one line here.
 *   (direct senders, not through emailMember)
 *   topup_receipt              Frenz AI deposit receipt / decline (lib/ai/topup-notify.ts)
 *   ad_campaign_notice         status of a PAID ad campaign — approved, rejected, refunds, ending
 *                              (lib/ads-platform/ad-notify.ts notifyAdvertiser)
 *   support_reply              the team answered the member's own message (lib/support/chat.ts)
 *
 * SECURITY — never silenced:
 *   sign_in_code               the one-time sign-in code (app/api/auth/otp)
 *
 * Nothing here is promotional/marketing email: the app sends none today. If one is added it is
 * OPTIONAL by definition, never transactional.
 *
 * MARKETING — 0322, the engagement engine (lib/notifications/campaigns). Not sent by anything yet.
 *   welcome / feature_tip / come_back   onboarding, "try this next" and "we saved your place" emails.
 *                              Everything OPTIONAL email obeys (the global switch, one-click unsubscribe)
 *                              AND the marketing answer, notification_settings.marketing_email: FALSE (an
 *                              explicit no) always blocks it. NULL (never answered) follows
 *                              MARKETING_UNANSWERED_ALLOWED below — owner decision D1, 2026-11-03: ALLOWED
 *                              until they opt out. Only a member the age check CONFIRMS is an adult is ever
 *                              sent one (owner decision D2: unknown age and known minors are both excluded).
 *   chat_reminder              is NOT marketing (owner: "chat reminders are social notifications"): an
 *                              optional email, like new_message.
 *
 * ── The switch ──────────────────────────────────────────────────────────────
 * notification_settings.optional_email (default true). No row, or a database from before 0253,
 * reads as allowed — nobody had a global switch to have turned off, and each member's per-creator
 * email choices (creator_notification_prefs) still decide whether a creator emails them at all.
 * Any OTHER read failure reads as NOT allowed: an optional email is never sent on a guess.
 *
 * ── The unsubscribe token ───────────────────────────────────────────────────
 * HMAC-SHA256 of a fixed label and the member id under a server key — 43 base64url characters,
 * unguessable, carrying no id or address. The table keeps only SHA-256(token) -> member, so a copy
 * of the table is not a set of working links. The key is EMAIL_UNSUBSCRIBE_SECRET when set, else
 * derived from the service-role key (already in every environment — no new variable, no redeploy).
 * Rotating either key changes future links; links already sent keep working through their stored
 * hash until the row is replaced by the member's next optional email.
 */

export type EmailCategory = "optional" | "marketing" | "transactional" | "security";

export const MEMBER_EMAIL_KINDS = {
  exclusive_announcement: "optional",
  exclusive_private_post: "optional",
  creator_new_subscriber: "optional",
  creator_new_member: "optional",
  subscription_renewal: "optional",
  ad_slot_waitlist: "optional",
  new_message: "optional",
  // Frenz Gift Coin Part 4.1: "you received a sticker gift" (lib/gift/gift-notify.ts). Optional: the member's own
  // gift-email switch (0294) AND this global switch both silence it. The gift itself is in the chat either way.
  gift_received: "optional",
  // 0295: "someone new wants to send you a message" (lib/social/message-request.ts) — never the message itself.
  // Optional: the member's own message-request email switch AND this global switch both silence it.
  message_request: "optional",
  // 0322: one reminder about a chat still unread after 48 hours (lib/notifications/campaigns). Social, not marketing.
  chat_reminder: "optional",
  // 2026-11-05 (owner): someone you recently chatted or interacted with posted / added a story. Social, not marketing,
  // and NOT in the campaigns' 3-a-day cap — only their own email switch and the unsubscribe link stop it.
  friend_activity: "optional",
  // 0341 (owner, 2026-12-10): "happy birthday" once a year to a member who gave their date of birth. A greeting, not a sale —
  // optional, so the global switch and the unsubscribe link stop it (lib/birthday/birthday-emails.ts).
  birthday: "optional",
  // 0322: the engagement engine's marketing emails — an explicit no always blocks (D1), confirmed adults only (D2), see above
  welcome: "marketing",
  feature_tip: "marketing",
  come_back: "marketing",
  credits_received: "transactional",
  withdrawal_decision: "transactional",
  withdrawal_update: "transactional",
  ai_video_ready: "transactional",
  // Frenz Coin Part 5 (owner, 2026-10-25): a receipt for every coin money movement — deposit, transfer sent / received,
  // withdrawal — to the member it belongs to (lib/coin/notify.ts). Money receipts are never optional.
  coin_transaction: "transactional",
  // 0317/0318: the Exclusive affiliate programme — your application was approved / not approved / paused / active again
  exclusive_affiliate_status: "transactional",
  // owner 2026-12-01: the Pro free trial's billing notices — "your card is charged tomorrow", "Pro started, you were
  // charged", "your card could not be charged" (lib/trial/member-notify.ts). About money the member agreed to: never optional.
  pro_trial_billing: "transactional",
} as const satisfies Record<string, EmailCategory>;
export type MemberEmailKind = keyof typeof MEMBER_EMAIL_KINDS;

/** The senders that don't go through emailMember, for the record (and the classification test). */
export const DIRECT_EMAIL_KINDS = {
  sign_in_code: "security",
  topup_receipt: "transactional",
  ad_campaign_notice: "transactional",
  support_reply: "transactional",
  // 2026-10-23: a code to change your own password (admin dashboard, Account → Password) — never optional
  password_code: "security",
  // Part 4.2: a code to reset your Frenz Coin transaction PIN (app/api/coin/pin/reset) — never optional
  coin_pin_reset: "security",
  // closeout: "your transaction PIN was changed / reset" (lib/coin/notify.ts) — never optional, never the PIN
  coin_pin_security: "security",
  // 0354: a code to reset your Private History PIN (app/api/history/private) — never optional
  history_pin_reset: "security",
  // 2026-10-23: a failed AI job, to the administrators only (lib/ai/failure-alert.ts)
  admin_ai_failure: "transactional",
  // Phase 4: an admin's test of a campaign email, to their OWN verified address only (lib/email/member-email.ts sendAdminTestEmail)
  admin_campaign_test: "transactional",
  // 2026-11-28 (owner): the admin's instant email (lib/email/admin-send.ts). To all / picked members it is OPTIONAL — the
  // global switch skips a member and each email carries the one-click unsubscribe. To ONE chosen member or address it is
  // a direct message like support_reply, sent as it is.
  admin_instant_email: "optional",
} as const satisfies Record<string, EmailCategory>;

/** Silenced by the global optional-email switch and carries the unsubscribe link: optional AND marketing email. */
export const isOptional = (kind: MemberEmailKind): boolean => MEMBER_EMAIL_KINDS[kind] === "optional" || MEMBER_EMAIL_KINDS[kind] === "marketing";
/** Additionally needs the marketing answer to allow it (D1), and a member the age check confirms is an adult (D2). */
export const isMarketing = (kind: MemberEmailKind): boolean => MEMBER_EMAIL_KINDS[kind] === "marketing";

/**
 * D1 / D2 (owner, 2026-11-03) live in lib/notifications/campaigns/policy.ts, shared with the campaign planner.
 * ⚠️ D1 is an opt-OUT default for members who never answered — NOT explicit opt-in, pending legal review.
 */
export { MARKETING_PROMPT_DEFAULT, MARKETING_UNANSWERED_ALLOWED, marketingAnswerAllows };

type Db = ReturnType<typeof createAdminClient>;
const PRE_0253 = (m: string) => /optional_email|email_unsubscribe_tokens|column|schema cache|does not exist/i.test(m);

/** Read at SEND time — the latest choice, never one cached from when the message was queued. */
export async function optionalEmailAllowed(userId: string, db: Db = createAdminClient()): Promise<boolean> {
  const { data, error } = await db.from("notification_settings").select("optional_email").eq("user_id", userId).maybeSingle();
  if (error) return PRE_0253(error.message);
  const v = (data as { optional_email?: unknown } | null)?.optional_email;
  return v !== false;
}

/** Many members at once (one bounded read), for a sender that pre-filters a page. Missing = allowed. */
export async function optionalEmailAllowedMany(userIds: readonly string[], db: Db = createAdminClient()): Promise<Set<string> | null> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return new Set();
  const { data, error } = await db.from("notification_settings").select("user_id, optional_email").in("user_id", ids);
  if (error) return PRE_0253(error.message) ? new Set(ids) : null;
  const off = new Set(((data ?? []) as { user_id: string; optional_email?: unknown }[]).filter((r) => r.optional_email === false).map((r) => r.user_id));
  return new Set(ids.filter((id) => !off.has(id)));
}

function unsubscribeKey(): Buffer | null {
  const own = process.env.EMAIL_UNSUBSCRIBE_SECRET;
  if (own && own.length >= 32) return Buffer.from(own, "utf8");
  const base = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return base ? createHash("sha256").update(`frenz-unsubscribe-key-v1:${base}`, "utf8").digest() : null;
}

export { TOKEN_RE };
export const hashToken = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

/** The member's token (derived, never stored raw). Null when no key is configured. */
export function unsubscribeTokenFor(userId: string): string | null {
  const key = unsubscribeKey();
  return key ? createHmac("sha256", key).update(`frenz-unsubscribe-v1:${userId}`, "utf8").digest("base64url") : null;
}

/**
 * WHAT an unsubscribe link turns off (Phase 3, 2026-11-03).
 *   optional   every optional email — the global switch. Every link sent before Phase 3 (no `s` in the URL)
 *              is this, and keeps doing exactly what it did.
 *   marketing  product updates, feature announcements and offers only (marketing_email = false). Chat, gift,
 *              creator and the other optional emails are NOT touched — a marketing email's link must not
 *              silence someone's messages.
 * The scope rides in the URL beside the token, unsigned, and that is safe: the token alone already authorises
 * the widest action (all optional email off) for its own member, so a scope can only pick a NARROWER "off" for
 * that same member — never another member, never "on". An unknown scope is refused, never guessed.
 */
export type UnsubscribeScope = "optional" | "marketing";
export function parseUnsubscribeScope(raw: unknown): UnsubscribeScope | null {
  if (raw === null || raw === undefined || raw === "" || raw === "optional") return "optional";
  return raw === "marketing" ? "marketing" : null;
}

/**
 * The URL an optional email carries, after making sure its hash is on file. Null = no link can be
 * offered (no key, or the table isn't there yet) — the email still respects the switch.
 */
export async function unsubscribeUrlFor(userId: string, db: Db = createAdminClient(), scope: UnsubscribeScope = "optional"): Promise<string | null> {
  const token = unsubscribeTokenFor(userId);
  if (!token) return null;
  const { error } = await db.from("email_unsubscribe_tokens").upsert({ token_hash: hashToken(token), user_id: userId }, { onConflict: "user_id" });
  if (error) return null;
  // the optional link stays byte-for-byte what it always was
  return `${SITE_URL}/api/email/unsubscribe?t=${token}${scope === "marketing" ? "&s=marketing" : ""}`;
}

export type UnsubscribeResult = { ok: true } | { ok: false; reason: "invalid" | "unavailable" };

/**
 * Turn email OFF for the token's member — all optional email (the default, every legacy link), or only marketing.
 * Idempotent (a second call is the same answer). The answer never says whose link it was, and an unknown token —
 * or an unknown scope — gets the same "invalid" as a malformed one: nothing is learned by trying.
 */
export async function unsubscribeWithToken(token: unknown, db: Db = createAdminClient(), scope: unknown = "optional"): Promise<UnsubscribeResult> {
  const what = parseUnsubscribeScope(scope);
  if (!what || typeof token !== "string" || !TOKEN_RE.test(token)) return { ok: false, reason: "invalid" };
  const { data, error } = await db.from("email_unsubscribe_tokens").select("user_id").eq("token_hash", hashToken(token)).maybeSingle();
  if (error) return { ok: false, reason: PRE_0253(error.message) ? "invalid" : "unavailable" };
  const userId = (data as { user_id?: string } | null)?.user_id;
  if (!userId) return { ok: false, reason: "invalid" };
  if (what === "marketing") {
    const m = await setMarketingEmail(userId, false, "unsubscribe_link", db);
    return m.ok ? { ok: true } : { ok: false, reason: "unavailable" };
  }
  const w = await db.from("notification_settings").upsert({ user_id: userId, optional_email: false, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  return w.error ? { ok: false, reason: "unavailable" } : { ok: true };
}

/**
 * May this member be sent a MARKETING email right now? Read at send time, like the optional switch.
 *
 * Only their own answer decides: an explicit no (false) never allows it; never answered follows D1 (allowed until they
 * opt out). 🔴 No age rule since 2026-11-05 (owner, replacing D2: "everyone, no age difference"), so the age table is
 * not read at all. A database from before 0322 (no column) or a failed read sends nothing.
 */
export async function marketingEmailAllowed(userId: string, db: Db = createAdminClient(), _now = new Date()): Promise<boolean> {
  const settings = await db.from("notification_settings").select("marketing_email").eq("user_id", userId).maybeSingle();
  if (settings.error) return false;
  return marketingAnswerAllows((settings.data as { marketing_email?: unknown } | null)?.marketing_email);
}

/** Record the member's OWN marketing answer (the caller passes the session user), with when and where it was given. */
export async function setMarketingEmail(userId: string, on: boolean, source: MarketingConsentSource, db: Db = createAdminClient(), now = new Date()): Promise<{ ok: boolean; pending?: boolean }> {
  const { error } = await db
    .from("notification_settings")
    .upsert({ user_id: userId, marketing_email: on, marketing_email_at: now.toISOString(), marketing_email_source: source, updated_at: now.toISOString() }, { onConflict: "user_id" });
  if (!error) return { ok: true };
  return /marketing_email|column|schema cache|does not exist/i.test(error.message) ? { ok: false, pending: true } : { ok: false };
}

/** Where a marketing answer was given — stored for proof of consent (0322 checks it is a short snake_case code). */
export type MarketingConsentSource = "settings" | "prompt" | "unsubscribe_link" | "admin_request";

/**
 * The member's marketing answer, for Settings. `answer` null = never answered; `effective` is what the email gate
 * does with that answer today (D1 — never answered is allowed), so the screen can say exactly what is happening.
 * `ready` false = 0322 hasn't run.
 */
export async function getMarketingEmailSetting(userId: string, db: Db = createAdminClient()): Promise<{ answer: boolean | null; effective: boolean; answeredAt: string | null; ready: boolean }> {
  const { data, error } = await db.from("notification_settings").select("marketing_email, marketing_email_at").eq("user_id", userId).maybeSingle();
  if (error) return { answer: null, effective: false, answeredAt: null, ready: false };
  const row = data as { marketing_email?: boolean | null; marketing_email_at?: string | null } | null;
  const answer = typeof row?.marketing_email === "boolean" ? row.marketing_email : null;
  return { answer, effective: marketingAnswerAllows(answer), answeredAt: row?.marketing_email_at ?? null, ready: true };
}

/** The member's own switch, for Settings. `ready` false = 0253 hasn't run (the switch can't be saved yet). */
export async function getOptionalEmailSetting(userId: string, db: Db = createAdminClient()): Promise<{ on: boolean; ready: boolean }> {
  const { data, error } = await db.from("notification_settings").select("optional_email").eq("user_id", userId).maybeSingle();
  if (error) return { on: true, ready: !PRE_0253(error.message) };
  return { on: (data as { optional_email?: unknown } | null)?.optional_email !== false, ready: true };
}

/** Set the member's OWN switch (the caller passes the session user — never an id from the request). */
export async function setOptionalEmail(userId: string, on: boolean, db: Db = createAdminClient()): Promise<{ ok: boolean; pending?: boolean }> {
  const { error } = await db.from("notification_settings").upsert({ user_id: userId, optional_email: on, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (!error) return { ok: true };
  return PRE_0253(error.message) ? { ok: false, pending: true } : { ok: false };
}
