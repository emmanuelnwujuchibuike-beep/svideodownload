import { parseIsoDate, todayUtc } from "@/lib/age/age";
import { MARKETING_UNANSWERED_ALLOWED, marketingAnswerAllows, UNKNOWN_AGE_POLICY } from "@/lib/notifications/campaigns/policy";
import type { CampaignChannel, CampaignDef, FeatureKey, FeatureSegment } from "@/lib/notifications/campaigns/registry";
import type { CategoryChannels } from "@/lib/notifications/campaigns/prefs";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  WHO A CAMPAIGN IS FOR — pure evaluators (Smart Notification Engine, Phase 1)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * No database, no clock of their own: the runner (a later phase) reads a small page of members in batched
 * queries over tables that already exist and hands each one here as a `MemberSnapshot`. Every rule is
 * pinned by segments.test.ts, including a case that fails when the rule is broken.
 *
 * Where each snapshot field comes from (audit 2026-11-03 — no new tracker, no write on any user action):
 *   createdAt        profiles.created_at (0322 indexes it)
 *   timezone         streaks.timezone, else notification_settings.quiet_hours_tz, else UTC
 *   lastActiveDate   streaks.last_activity_date — the member's own calendar day, written once a day on any
 *                    visit (features/streaks/streak-tracker.tsx). Null = no visit recorded since joining.
 *   usage            downloads (user_id) · ai_jobs (user_id) · post_watch_events (viewer_id) ·
 *                    posts / stories / follows / conversation_members — each an indexed "any row?" read
 *   age              age_checks (0261) — only the outcome, never a date of birth
 */

/** What the member has ever used. */
export type FeatureUsage = Record<FeatureKey, boolean>;

export interface MemberSnapshot {
  userId: string;
  /** ISO timestamp */
  createdAt: string;
  timezone: string | null;
  /** YYYY-MM-DD, the member's own day */
  lastActiveDate: string | null;
  usage: FeatureUsage;
  /** the age_checks row's outcome, or null when they never answered */
  age: { result: unknown; eligibleOn: unknown } | null;
  suspended: boolean;
  deletionRequested: boolean;
}

export type Evaluation = { due: true; anchor: string; suggest?: FeatureKey } | { due: false; reason: SkipReason };

export type SkipReason =
  | "suspended"
  | "deleting"
  | "minor"
  | "age_unknown"
  | "too_new"
  | "too_old"
  | "not_in_window"
  | "active_since_signup"
  | "not_away_long_enough"
  | "away_too_long"
  | "not_this_segment"
  | "not_recently_active"
  | "wrong_trigger";

/* ── time, in the member's own zone ──────────────────────────────────────── */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A real IANA zone or UTC — a stored zone the runtime cannot format in is treated as UTC, never thrown on. */
function zoneOrUtc(tz: string | null | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/** The calendar date (YYYY-MM-DD) it is for someone in `tz` at `now`. */
export function localDate(now: Date, tz: string | null | undefined): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zoneOrUtc(tz), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** The hour (0-23) it is for someone in `tz` at `now`. */
export function localHour(now: Date, tz: string | null | undefined): number {
  const h = Number.parseInt(new Intl.DateTimeFormat("en-US", { timeZone: zoneOrUtc(tz), hour: "numeric", hourCycle: "h23" }).format(now), 10);
  return Number.isFinite(h) ? h % 24 : now.getUTCHours();
}

/** Whole days from calendar date `from` to `to` (both YYYY-MM-DD). NaN if either is not a real date. */
export function daysBetween(from: string, to: string): number {
  const a = parseIsoDate(from);
  const b = parseIsoDate(to);
  return a && b ? Math.round((b.getTime() - a.getTime()) / DAY) : Number.NaN;
}

/** Inside the [start, end) local-hour sending window. */
/**
 * Inside the window in the member's own time AND in Lagos time (owner, 2026-11-05: "none must be midnight or late
 * night in Nigeria Lagos time"). A member with no saved timezone counts as UTC, so at 21:22 UTC (22:22 in Lagos) the
 * member-time check alone let 29 emails through. Both clocks must agree now.
 */
export function inLocalWindow(now: Date, tz: string | null | undefined, start: number, end: number): boolean {
  const h = localHour(now, tz);
  const lagos = localHour(now, "Africa/Lagos");
  return h >= start && h < end && lagos >= start && lagos < end;
}

export function accountAgeHours(s: Pick<MemberSnapshot, "createdAt">, now: Date): number {
  const t = Date.parse(s.createdAt);
  return Number.isFinite(t) ? (now.getTime() - t) / HOUR : Number.NaN;
}

/**
 * Days since the member was last here, by their own calendar. No visit on record: days since the day they
 * joined (the account exists, so that day counts as a visit).
 */
export function inactiveDays(s: Pick<MemberSnapshot, "createdAt" | "timezone" | "lastActiveDate">, now: Date): number {
  const today = localDate(now, s.timezone);
  const since = s.lastActiveDate ?? localDate(new Date(s.createdAt), s.timezone);
  return daysBetween(since, today);
}

/* ── age (owner, 2026-11-03: "Exclude under-18 users from marketing campaigns") ── */

/**
 * The age_checks rule (0261), as lib/age/server.ts reads it: a 'minor' row stands until the day they turn 18.
 * A minor row without a readable date is still a minor — this fails closed.
 */
export function isKnownMinor(result: unknown, eligibleOn: unknown, now: Date = new Date()): boolean {
  if (result !== "minor") return false;
  const until = parseIsoDate(eligibleOn);
  return !until || until > todayUtc(now);
}

/**
 * D2 (owner, 2026-11-03): marketing reaches only a member the age check CONFIRMS is an adult. A known minor is
 * out, and so is a member who never answered (UNKNOWN_AGE_POLICY = "exclude", lib/notifications/campaigns/policy.ts).
 * An 'adult' row is final in 0261. Shared with the email gate (lib/email/consent.ts marketingEmailAllowed).
 */
export function marketingAgeVerdict(age: MemberSnapshot["age"], now: Date = new Date()): "adult" | "minor" | "unknown" {
  if (isKnownMinor(age?.result, age?.eligibleOn, now)) return "minor";
  return age?.result === "adult" ? "adult" : "unknown";
}

/**
 * 🔴 NO AGE RULE ANY MORE (owner, 2026-11-05, replacing D2: "the notification should not be only sent to people who
 * confirmed their age — everyone, no age difference"). Every member may receive campaigns and campaign email; the age
 * verdict above is kept only for reporting.
 */
export function marketingAgeAllows(_age: MemberSnapshot["age"], _now: Date = new Date()): boolean {
  void UNKNOWN_AGE_POLICY;
  return true;
}

/** May this member receive anything from a campaign of this audience at all? (Channels are decided separately.) */
export function audienceAllows(def: Pick<CampaignDef, "audience">, s: MemberSnapshot, now: Date): { ok: true } | { ok: false; reason: SkipReason } {
  if (s.suspended) return { ok: false, reason: "suspended" };
  if (s.deletionRequested) return { ok: false, reason: "deleting" };
  // the chat reminder is social: no marketing age rule (owner, 2026-11-03)
  // no age rule for any audience since 2026-11-05 (owner) — see marketingAgeAllows
  void def;
  void now;
  return { ok: true };
}

/* ── feature discovery ───────────────────────────────────────────────────── */

const SEGMENT_OF: Record<FeatureKey, FeatureSegment> = { downloads: "download_only", ai: "ai_only", reels: "reels_only", social: "social_only" };
/** Which unused feature to suggest first — the order the product is introduced in. */
const SUGGEST_ORDER: readonly FeatureKey[] = ["downloads", "ai", "reels", "social"];

/** The member's discovery segment: one feature only, some but not all, or none (nothing used yet, or everything). */
export function featureSegment(usage: FeatureUsage): FeatureSegment | null {
  const used = SUGGEST_ORDER.filter((f) => usage[f]);
  if (used.length === 1) return SEGMENT_OF[used[0]!];
  if (used.length > 1 && used.length < SUGGEST_ORDER.length) return "unexplored";
  return null;
}

export function suggestFeature(usage: FeatureUsage): FeatureKey | null {
  return SUGGEST_ORDER.find((f) => !usage[f]) ?? null;
}

/* ── the one question: is this campaign due for this member, and which occurrence is it? ── */

/**
 * `anchor` names the occurrence, and becomes part of the ledger's unique key (0322) — so the same occurrence
 * can never be sent twice, while a genuinely new one (another spell away, another cooldown period) can:
 *   signup_age        "signup"                       once per account
 *   feature_segment   "p<period>"                    once per cooldown period
 *   inactive_days     "<last visit day>"             once per spell away, per milestone (D3: 2, 5, 10, 21, 30, 60, 90, 120, 150)
 */
export function evaluateCampaign(def: Pick<CampaignDef, "audience" | "trigger">, s: MemberSnapshot, now: Date): Evaluation {
  const allowed = audienceAllows(def, s, now);
  if (!allowed.ok) return { due: false, reason: allowed.reason };
  const t = def.trigger;
  const ageH = accountAgeHours(s, now);
  if (!Number.isFinite(ageH)) return { due: false, reason: "too_new" };

  switch (t.type) {
    case "signup_age": {
      if (ageH < t.fromHours) return { due: false, reason: "too_new" };
      if (ageH >= t.toHours) return { due: false, reason: "too_old" };
      if (t.onlyIfNoActivity) {
        const joined = localDate(new Date(s.createdAt), s.timezone);
        if (s.lastActiveDate && daysBetween(joined, s.lastActiveDate) > 0) return { due: false, reason: "active_since_signup" };
      }
      return { due: true, anchor: "signup" };
    }
    case "feature_segment": {
      if (ageH < t.minAccountAgeDays * 24) return { due: false, reason: "too_new" };
      // Phase 4: "any" = some features used but not all (the admin audience "has not explored every feature")
      const seg = featureSegment(s.usage);
      if (t.segment === "any" ? seg === null : seg !== t.segment) return { due: false, reason: "not_this_segment" };
      if (!(inactiveDays(s, now) <= t.maxInactiveDays)) return { due: false, reason: "not_recently_active" };
      const period = Math.floor(daysBetween("1970-01-01", localDate(now, s.timezone)) / t.cooldownDays);
      const suggest = suggestFeature(s.usage);
      return { due: true, anchor: `p${period}`, ...(suggest ? { suggest } : {}) };
    }
    case "inactive_days": {
      if (ageH < t.minAccountAgeHours) return { due: false, reason: "too_new" };
      const away = inactiveDays(s, now);
      if (!Number.isFinite(away) || away < t.days) return { due: false, reason: "not_away_long_enough" };
      if (away >= t.untilDays) return { due: false, reason: "away_too_long" };
      // once per spell away: the spell is named by the last visit day, so coming back and leaving again is a new spell
      return { due: true, anchor: s.lastActiveDate ?? localDate(new Date(s.createdAt), s.timezone) };
    }
    case "everyone":
      // every member, once per campaign: the anchor is constant, so the ledger's unique key (0322) stops a repeat
      return { due: true, anchor: "all" };
    default:
      // chat reminders are decided per conversation (chatReminderDecision), never per member
      return { due: false, reason: "wrong_trigger" };
  }
}

/* ── channels (owner 2026-11-03: both when both are on — push never suppresses email) ── */

export interface ChannelInputs {
  /** this campaign's category, from prefs.ts parseEngagementPrefs */
  categoryChoice: CategoryChannels;
  /** the member has at least one push subscription */
  hasPushDevice: boolean;
  /** notification_settings master_enabled AND push_enabled (sendSmartPush applies the rest — quiet hours, DND, rules) */
  pushAllowed: boolean;
  /** a usable address on file */
  hasEmail: boolean;
  /** notification_settings.optional_email (0253) */
  optionalEmail: boolean;
  /** notification_settings.marketing_email (0322): null = never answered */
  marketingEmail: boolean | null;
  /** D1 (policy.ts) — passed in only by tests; the planner otherwise uses the owner's setting */
  unansweredAllowed?: boolean;
}

export type ChannelSkip = "not_in_campaign" | "member_choice" | "no_device" | "push_off" | "no_email" | "optional_email_off" | "no_marketing_consent";
export type ChannelPlan = Record<CampaignChannel, { send: true } | { send: false; reason: ChannelSkip }>;

/**
 * Each channel decided on its own facts only. Nothing about one channel is an input to the other — the
 * owner's rule made structural, and pinned by a test that flips every push input and watches email not move.
 */
export function planChannels(def: Pick<CampaignDef, "audience" | "channels">, i: ChannelInputs): ChannelPlan {
  const push = (() => {
    if (!def.channels.includes("push")) return { send: false as const, reason: "not_in_campaign" as const };
    if (!i.categoryChoice.push) return { send: false as const, reason: "member_choice" as const };
    if (!i.pushAllowed) return { send: false as const, reason: "push_off" as const };
    if (!i.hasPushDevice) return { send: false as const, reason: "no_device" as const };
    return { send: true as const };
  })();
  const email = (() => {
    if (!def.channels.includes("email")) return { send: false as const, reason: "not_in_campaign" as const };
    if (!i.categoryChoice.email) return { send: false as const, reason: "member_choice" as const };
    if (!i.hasEmail) return { send: false as const, reason: "no_email" as const };
    if (!i.optionalEmail) return { send: false as const, reason: "optional_email_off" as const };
    // D1: an explicit no always blocks; never answered follows the owner's policy. Never asked of a social campaign.
    if (def.audience === "marketing" && !marketingAnswerAllows(i.marketingEmail, i.unansweredAllowed ?? MARKETING_UNANSWERED_ALLOWED)) {
      return { send: false as const, reason: "no_marketing_consent" as const };
    }
    return { send: true as const };
  })();
  return { push, email };
}

/* ── the daily cap ────────────────────────────────────────────────────────── */

/**
 * At most this many MARKETING campaigns reach a member in any 24 hours, across both channels (a campaign sent
 * by push and email counts once). Chat reminders are social and do not count. 🟡 Phase 3 also counts the
 * streak pushes of the same day (audit §4: a 2-day nudge and "your streak ended" must not land together).
 */
export const DAILY_MARKETING_CAP = 1;

export function underDailyCap(marketingCampaignsInLast24h: number, cap: number = DAILY_MARKETING_CAP): boolean {
  return marketingCampaignsInLast24h < cap;
}

/* ── E. the 48-hour chat reminder, per conversation ──────────────────────── */

/**
 * One UNREAD BATCH: the messages a recipient has not read since they last replied (direct / secret), or the
 * unread messages that @mention them since they last read or wrote in the group. The batch starts at its
 * OLDEST unread message — `unreadSince` — and that time is the reminder's anchor: it does not move while the
 * batch stays unread (newer messages join the same batch), so the whole 24-hour window has ONE anchor, and only
 * reading or replying can end the batch and let a later one begin.
 */
export interface ChatReminderFacts {
  conversationId: string;
  conversationType: "direct" | "secret" | "group" | string;
  recipientId: string;
  /** ISO time of the batch's oldest unread message (for a group: its oldest unread @mention). Null: nothing unread. */
  unreadSince: string | null;
  /** the batch's first message still exists and is not deleted (rechecked before delivery) */
  messageExists: boolean;
  /** the recipient wrote in the chat after `unreadSince` */
  recipientReplied: boolean;
  /** group only: the unread batch contains a message that @mentions the recipient */
  mentionedInUnread: boolean;
  /** conversation_members.muted / archived */
  muted: boolean;
  archived: boolean;
  /** hidden_at on or after the chat's last activity — the inbox rule: new activity un-hides a chat (0068) */
  hidden: boolean;
  /** a block or a messaging restriction, either way (the rule sendMessage uses) */
  blocked: boolean;
  /** lib/social/message-request.ts — a stranger's unanswered message never gets a reminder */
  messageRequest: boolean;
  /** the recipient is not an active member (left_at set, or no membership row) */
  left: boolean;
}

export type ChatSkip =
  | "not_yet"
  | "too_late"
  | "read"
  | "message_gone"
  | "answered"
  | "muted"
  | "archived"
  | "hidden"
  | "blocked"
  | "message_request"
  | "left"
  | "group_without_mention"
  | "bad_time";

/** Inside a chat reminder's window: at least `afterHours` after the batch began, and less than `afterHours + windowHours`. */
export function chatReminderWindow(t: { afterHours: number; windowHours: number }, now: Date): { from: string; until: string } {
  return { from: new Date(now.getTime() - (t.afterHours + t.windowHours) * HOUR).toISOString(), until: new Date(now.getTime() - t.afterHours * HOUR).toISOString() };
}

/**
 * Due once the batch's oldest unread message is `afterHours` old and every condition still holds. Called with
 * facts read at delivery time, so "cancel when read or answered" is this check — reading a chat writes nothing
 * extra. Group chats remind only about a message that mentions the recipient (owner, 2026-11-03), and an
 * archived chat never gets one (owner decision D5).
 */
export function chatReminderDecision(
  t: { afterHours: number; windowHours: number },
  f: ChatReminderFacts,
  now: Date,
): { due: true; ref: string; anchor: string } | { due: false; reason: ChatSkip } {
  if (!f.messageExists) return { due: false, reason: "message_gone" };
  if (!f.unreadSince) return { due: false, reason: "read" };
  const at = Date.parse(f.unreadSince);
  if (!Number.isFinite(at)) return { due: false, reason: "bad_time" };
  const ageH = (now.getTime() - at) / HOUR;
  if (ageH < t.afterHours) return { due: false, reason: "not_yet" };
  if (ageH >= t.afterHours + t.windowHours) return { due: false, reason: "too_late" };
  if (f.left) return { due: false, reason: "left" };
  if (f.recipientReplied) return { due: false, reason: "answered" };
  if (f.conversationType === "group" && !f.mentionedInUnread) return { due: false, reason: "group_without_mention" };
  if (f.muted) return { due: false, reason: "muted" };
  if (f.archived) return { due: false, reason: "archived" };
  if (f.hidden) return { due: false, reason: "hidden" };
  if (f.blocked) return { due: false, reason: "blocked" };
  if (f.messageRequest) return { due: false, reason: "message_request" };
  return { due: true, ref: f.conversationId, anchor: new Date(at).toISOString() };
}

/**
 * The oldest message of the unread batch: unread messages (already filtered to the other person / the mentions)
 * after the recipient's own last message in the chat. Pure, so the "a reply ends the batch" rule is tested here.
 */
export function batchStart(unreadTimes: readonly string[], recipientLastWroteAt: string | null): string | null {
  const after = recipientLastWroteAt ? Date.parse(recipientLastWroteAt) : Number.NEGATIVE_INFINITY;
  let oldest: number | null = null;
  for (const s of unreadTimes) {
    const t = Date.parse(s);
    if (Number.isFinite(t) && t > after && (oldest === null || t < oldest)) oldest = t;
  }
  return oldest === null ? null : new Date(oldest).toISOString();
}
