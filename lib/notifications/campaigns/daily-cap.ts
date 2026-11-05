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
 * campaign sender is Phase 4 — nothing sends a marketing campaign yet — and it must ask `campaignAllowedToday`.
 * Counting reads what already exists: no write on any page view, message or ordinary activity.
 */

export const CAMPAIGNS_PER_LOCAL_DAY = 1;
const STREAK_PUSH_TYPES = ["streak_reminder", "streak_lost"] as const;

export type CapSkip = "streak_sent_today" | "streak_due_today" | "campaign_sent_today";

export interface EngagementToday {
  /** distinct marketing campaigns sent today (any channel) */
  campaignsSent: number;
  /** streak reminder / streak-ended rows today */
  streakPushes: number;
  /** a streak reminder is still owed today */
  streakDue: boolean;
}

/** Pure: may a campaign go to this member today? */
export function campaignAllowedToday(t: EngagementToday): { allowed: true } | { allowed: false; reason: CapSkip } {
  if (t.streakPushes > 0) return { allowed: false, reason: "streak_sent_today" };
  if (t.streakDue) return { allowed: false, reason: "streak_due_today" };
  if (t.campaignsSent >= CAMPAIGNS_PER_LOCAL_DAY) return { allowed: false, reason: "campaign_sent_today" };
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

const MARKETING_KEYS = (CAMPAIGNS as readonly CampaignDef[]).filter((c) => c.audience === "marketing").map((c) => c.key);

type Db = ReturnType<typeof createAdminClient>;

/**
 * Read today's engagement for one member — three small indexed reads, no writes. A failed read counts as
 * "something already went today" (the campaign waits a day), never as "nothing did": a cap must not fail open.
 */
export async function readEngagementToday(db: Db, userId: string, now: Date, tz: string | null): Promise<EngagementToday> {
  const since = localDayStartUtc(now, tz).toISOString();
  const today = localDate(now, tz);
  const [sends, streakRows, streak] = await Promise.all([
    db.from("notification_campaign_sends").select("campaign_key").eq("user_id", userId).eq("status", "sent").gte("sent_at", since).in("campaign_key", MARKETING_KEYS),
    db.from("notifications").select("id").eq("user_id", userId).in("type", [...STREAK_PUSH_TYPES]).gte("created_at", since).limit(5),
    db.from("streaks").select("current_streak, last_activity_date").eq("user_id", userId).maybeSingle(),
  ]);
  if (sends.error || streakRows.error) return { campaignsSent: CAMPAIGNS_PER_LOCAL_DAY, streakPushes: 1, streakDue: true };
  return {
    campaignsSent: new Set(((sends.data ?? []) as { campaign_key: string }[]).map((r) => r.campaign_key)).size,
    streakPushes: ((streakRows.data ?? []) as unknown[]).length,
    streakDue: streak.error ? true : streakReminderDue(streak.data as { current_streak?: number; last_activity_date?: string } | null, today),
  };
}
