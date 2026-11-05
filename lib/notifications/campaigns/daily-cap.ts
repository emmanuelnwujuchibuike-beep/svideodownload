import { daysBetween, localDate } from "@/lib/notifications/campaigns/segments";
import { CAMPAIGNS, type CampaignDef } from "@/lib/notifications/campaigns/registry";
import type { createAdminClient } from "@/lib/supabase/admin";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE SHARED DAILY CAP — campaigns and streak pushes (Phase 3, 2026-11-03)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * WHAT IS COUNTED — "engagement nudges", the pushes and emails the product starts on its own:
 *   · marketing campaigns (onboarding, feature tips, come-back)       — the ledger, status 'sent'
 *   · streak reminders and "your streak ended" pushes                 — their Notification Center rows (0132)
 *
 * WHAT IS NEVER COUNTED OR LIMITED HERE — everything a person or the member's own account caused: messages,
 * mentions, comments, replies, follows, gifts, chat reminders (social), security alerts, payments, receipts,
 * withdrawals, admin announcements. They keep their own priorities and rules exactly as before. A cap that
 * could silence any of them is not invented.
 *
 * THE RULES, in priority order:
 *   1. Streak pushes come first and are NEVER suppressed by a campaign — they protect something the member
 *      built, they are time-critical, and they were here first (lib/streaks/reminders.ts is unchanged).
 *   2. A campaign is not sent on a day — the member's own LOCAL calendar day — on which:
 *        a. a streak reminder or "streak ended" push already went, or
 *        b. a streak reminder is still DUE today (they were here yesterday, not yet today, with a streak running —
 *           the 14:00 reminder is coming; the campaign yields rather than take its place), or
 *        c. another marketing campaign already went (one campaign per local day, across BOTH channels — push and
 *           email of the same campaign count once).
 *   3. Quiet hours and Do Not Disturb still hold any campaign push (sendSmartPush, low priority), and campaigns
 *      only send inside the member's local daytime window (registry `localWindow`, 10:00–20:00 by default).
 * So a member gets at most ONE engagement nudge per local day: the streak's, or failing that, one campaign.
 *
 * WHERE IT IS ENFORCED: on the campaign side only (the streak side yields to nothing, rule 1). The marketing
 * campaign sender (Phase 4, runner.ts) asks `campaignAllowedToday` before its claim and again right before sending.
 * Counting reads what already exists: no write on any page view, message or ordinary activity.
 */

export const CAMPAIGNS_PER_LOCAL_DAY = 1;
/**
 * 🔴 ONE CAMPAIGN MESSAGE PER 5 HOURS (owner, 2026-11-05: "one user should not receive more than one category at once,
 * once in 5 hours"). The window is the last 5 hours, not the local day: a member can hear from Frenz again 5 hours after
 * the last campaign (or streak) message — never two at once. CAMPAIGNS_PER_LOCAL_DAY keeps its name for callers; it is
 * now "per window".
 */
export const CAMPAIGN_GAP_MS = 5 * 60 * 60 * 1000;
/**
 * 🔴 UP TO 3 A DAY, EACH A DIFFERENT CATEGORY (owner, 2026-11-05: "each person can receive up to 3 different emails and
 * different push a day of different categories"), still never two within 5 hours. "Category" is the campaign's family:
 * the come-back bands (come_back_2d … _150d) are one category, so a member never gets two come-back messages in a day.
 */
export const CAMPAIGNS_PER_DAY = 3;
const windowStart = (now: Date) => new Date(now.getTime() - CAMPAIGN_GAP_MS);
/** come_back_10d → come_back · onboarding_welcome → onboarding_welcome */
export const campaignFamily = (key: string) => key.replace(/_\d+[dh]$/, "");
const STREAK_PUSH_TYPES = ["streak_reminder", "streak_lost"] as const;

export type CapSkip = "streak_sent_today" | "streak_due_today" | "campaign_sent_today" | "daily_limit" | "category_sent_today";

export interface EngagementToday {
  /** distinct marketing campaigns sent in the last 5 hours (any channel) */
  campaignsSent: number;
  /** distinct marketing campaigns sent today, the member's own calendar day */
  sentToday?: number;
  /** the categories (families) already sent today */
  familiesToday?: string[];
  /** streak reminder / streak-ended rows today */
  streakPushes: number;
  /** a streak reminder is still owed today */
  streakDue: boolean;
}

/** Pure: may a campaign go to this member today? */
export function campaignAllowedToday(t: EngagementToday, key?: string): { allowed: true } | { allowed: false; reason: CapSkip } {
  if (t.streakPushes > 0) return { allowed: false, reason: "streak_sent_today" };
  if (t.campaignsSent >= CAMPAIGNS_PER_LOCAL_DAY) return { allowed: false, reason: "campaign_sent_today" };
  if ((t.sentToday ?? 0) >= CAMPAIGNS_PER_DAY) return { allowed: false, reason: "daily_limit" };
  if (key && (t.familiesToday ?? []).includes(campaignFamily(key))) return { allowed: false, reason: "category_sent_today" };
  return { allowed: true };
}

/** Pure: is a streak reminder still owed today — a running streak, last here YESTERDAY by their own calendar. */
export function streakReminderDue(streak: { current_streak?: number | null; last_activity_date?: string | null } | null, today: string): boolean {
  if (!streak || !(Number(streak.current_streak) > 0) || !streak.last_activity_date) return false;
  return daysBetween(streak.last_activity_date, today) === 1;
}

/**
 * The UTC instant the member's local day began. Whole-day precision across DST: the offset is measured at `now`
 * and at the candidate midnight, and the midnight's own offset wins.
 */
export function localDayStartUtc(now: Date, tz: string | null | undefined): Date {
  const today = localDate(now, tz);
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const midnightUtcGuess = Date.UTC(y, m - 1, d);
  const offsetAt = (at: number) => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz || "UTC", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(at));
    const g = (k: string) => Number(parts.find((p) => p.type === k)?.value ?? 0);
    return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour") % 24, g("minute")) - at;
  };
  let start = midnightUtcGuess - offsetAt(midnightUtcGuess);
  start = midnightUtcGuess - offsetAt(start);
  return new Date(start);
}

/**
 * The SOCIAL campaigns never count toward the cap. Everything else in the ledger is marketing — the code-declared
 * campaigns AND the ones an admin creates in the dashboard (Phase 4, keys `c_…`), so they are filtered out by name
 * rather than listed in: a new admin campaign counts the moment it sends.
 */
const SOCIAL_KEYS = new Set((CAMPAIGNS as readonly CampaignDef[]).filter((c) => c.audience === "social").map((c) => c.key));
/** `exceptKey`: the campaign being sent — its own other channel or a retry of the same occurrence is not ANOTHER campaign. */
const marketingKeys = (rows: readonly { campaign_key: string }[], exceptKey?: string) => [...new Set(rows.filter((r) => !SOCIAL_KEYS.has(r.campaign_key) && r.campaign_key !== exceptKey).map((r) => r.campaign_key))];
const marketingSent = (rows: readonly { campaign_key: string }[], exceptKey?: string) => marketingKeys(rows, exceptKey).length;
const earlier = (a: Date, b: Date) => (a.getTime() < b.getTime() ? a : b);

type Db = ReturnType<typeof createAdminClient>;

/**
 * Read today's engagement for one member — three small indexed reads, no writes. A failed read counts as
 * "something already went today" (the campaign waits a day), never as "nothing did": a cap must not fail open.
 */
export async function readEngagementToday(db: Db, userId: string, now: Date, tz: string | null, exceptKey?: string): Promise<EngagementToday> {
  const since = windowStart(now).toISOString();
  const dayStart = localDayStartUtc(now, tz);
  const readFrom = earlier(dayStart, windowStart(now)).toISOString();
  const today = localDate(now, tz);
  const [sends, streakRows, streak] = await Promise.all([
    db.from("notification_campaign_sends").select("campaign_key, sent_at").eq("user_id", userId).eq("status", "sent").gte("sent_at", readFrom).limit(50),
    db.from("notifications").select("id").eq("user_id", userId).in("type", [...STREAK_PUSH_TYPES]).gte("created_at", since).limit(5),
    db.from("streaks").select("current_streak, last_activity_date").eq("user_id", userId).maybeSingle(),
  ]);
  if (sends.error || streakRows.error) return { campaignsSent: CAMPAIGNS_PER_LOCAL_DAY, streakPushes: 1, streakDue: true };
  const rows = (sends.data ?? []) as { campaign_key: string; sent_at: string }[];
  const inGap = rows.filter((r) => Date.parse(r.sent_at) >= windowStart(now).getTime());
  const todayRows = rows.filter((r) => Date.parse(r.sent_at) >= dayStart.getTime());
  return {
    campaignsSent: marketingSent(inGap, exceptKey),
    sentToday: marketingSent(todayRows, exceptKey),
    familiesToday: marketingKeys(todayRows, exceptKey).map(campaignFamily),
    streakPushes: ((streakRows.data ?? []) as unknown[]).length,
    streakDue: streak.error ? true : streakReminderDue(streak.data as { current_streak?: number; last_activity_date?: string } | null, today),
  };
}

/** Rows a batched read may return before it can no longer be trusted to be complete (PostgREST truncates silently). */
const MANY_LIMIT = 2000;

/**
 * `readEngagementToday` for a PAGE of members in three reads instead of three per member (Phase 4, the campaign
 * runner). Each member is judged against their OWN local midnight. Any failed or possibly truncated read makes
 * every member in the page "something already went today" — the cap fails closed here too.
 */
export async function readEngagementTodayMany(db: Db, members: readonly { userId: string; tz: string | null }[], now: Date, exceptKey?: string): Promise<Map<string, EngagementToday>> {
  const out = new Map<string, EngagementToday>();
  if (!members.length) return out;
  const closed: EngagementToday = { campaignsSent: CAMPAIGNS_PER_LOCAL_DAY, streakPushes: 1, streakDue: true };
  const ids = members.map((m) => m.userId);
  const gapStart = windowStart(now).getTime();
  const dayStartOf = new Map(members.map((m) => [m.userId, localDayStartUtc(now, m.tz).getTime()]));
  const earliest = new Date(Math.min(gapStart, ...dayStartOf.values())).toISOString();
  const [sends, streakRows, streaks] = await Promise.all([
    db.from("notification_campaign_sends").select("user_id, campaign_key, sent_at").in("user_id", ids).eq("status", "sent").gte("sent_at", earliest).limit(MANY_LIMIT),
    db.from("notifications").select("user_id, created_at").in("user_id", ids).in("type", [...STREAK_PUSH_TYPES]).gte("created_at", earliest).limit(MANY_LIMIT),
    db.from("streaks").select("user_id, current_streak, last_activity_date").in("user_id", ids),
  ]);
  const sendRows = (sends.data ?? []) as { user_id: string; campaign_key: string; sent_at: string }[];
  const streakPushRows = (streakRows.data ?? []) as { user_id: string; created_at: string }[];
  if (sends.error || streakRows.error || streaks.error || sendRows.length >= MANY_LIMIT || streakPushRows.length >= MANY_LIMIT) {
    for (const id of ids) out.set(id, closed);
    return out;
  }
  const streakOf = new Map(((streaks.data ?? []) as { user_id: string; current_streak?: number; last_activity_date?: string }[]).map((r) => [r.user_id, r]));
  for (const m of members) {
    const mine = sendRows.filter((r) => r.user_id === m.userId);
    const todayRows = mine.filter((r) => Date.parse(r.sent_at) >= dayStartOf.get(m.userId)!);
    out.set(m.userId, {
      campaignsSent: marketingSent(mine.filter((r) => Date.parse(r.sent_at) >= gapStart), exceptKey),
      sentToday: marketingSent(todayRows, exceptKey),
      familiesToday: marketingKeys(todayRows, exceptKey).map(campaignFamily),
      streakPushes: streakPushRows.filter((r) => r.user_id === m.userId && Date.parse(r.created_at) >= gapStart).length,
      streakDue: streakReminderDue(streakOf.get(m.userId) ?? null, localDate(now, m.tz)),
    });
  }
  return out;
}
