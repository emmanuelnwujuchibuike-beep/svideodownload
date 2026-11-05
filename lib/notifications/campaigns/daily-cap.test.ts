import { describe, expect, it } from "vitest";

import { decideDelivery } from "@/lib/notifications/attention";
import { DEFAULT_NOTIFICATION_SETTINGS } from "@/lib/social/notification-settings";
import { fakeDb } from "@/lib/testing/fake-supabase";

import { campaignAllowedToday, CAMPAIGNS_PER_LOCAL_DAY, localDayStartUtc, readEngagementToday, streakReminderDue } from "./daily-cap";
import { inLocalWindow } from "./segments";

/*
  The shared daily cap (Phase 3): campaigns and streak pushes, counted per the member's LOCAL day, streak first.
  Social, security and transactional notifications are not part of it — and nothing here can hold them.
*/

const U = "00000000-0000-4000-8000-000000000001";
const none = { campaignsSent: 0, streakPushes: 0, streakDue: false };

describe("the rule", () => {
  it("one campaign per local day", () => {
    expect(CAMPAIGNS_PER_LOCAL_DAY).toBe(1);
    expect(campaignAllowedToday(none)).toEqual({ allowed: true });
    expect(campaignAllowedToday({ ...none, campaignsSent: 1 })).toEqual({ allowed: false, reason: "campaign_sent_today" });
  });

  // 2026-11-05 (owner): "once in 5 hours" — only what was SENT in the window holds a campaign
  it("a streak push in the last 5 hours holds every campaign; one merely owed later does not", () => {
    expect(campaignAllowedToday({ ...none, streakPushes: 1 })).toEqual({ allowed: false, reason: "streak_sent_today" });
    expect(campaignAllowedToday({ ...none, streakDue: true })).toEqual({ allowed: true });
  });

  it("a streak reminder is owed only to a running streak last seen YESTERDAY (their calendar)", () => {
    expect(streakReminderDue({ current_streak: 4, last_activity_date: "2026-11-02" }, "2026-11-03")).toBe(true);
    expect(streakReminderDue({ current_streak: 4, last_activity_date: "2026-11-03" }, "2026-11-03")).toBe(false); // here today
    expect(streakReminderDue({ current_streak: 4, last_activity_date: "2026-10-30" }, "2026-11-03")).toBe(false); // already broken
    expect(streakReminderDue({ current_streak: 0, last_activity_date: "2026-11-02" }, "2026-11-03")).toBe(false);
    expect(streakReminderDue(null, "2026-11-03")).toBe(false);
  });
});

describe("the member's local day", () => {
  it("starts at THEIR midnight: Lagos (UTC+1), Los Angeles (UTC-8), Kolkata (UTC+5:30), UTC", () => {
    const now = new Date("2026-11-03T12:00:00Z");
    expect(localDayStartUtc(now, "Africa/Lagos").toISOString()).toBe("2026-11-02T23:00:00.000Z");
    expect(localDayStartUtc(now, "America/Los_Angeles").toISOString()).toBe("2026-11-03T08:00:00.000Z");
    expect(localDayStartUtc(now, "Asia/Kolkata").toISOString()).toBe("2026-11-02T18:30:00.000Z");
    expect(localDayStartUtc(now, null).toISOString()).toBe("2026-11-03T00:00:00.000Z");
  });

  it("a minute before and after local midnight are different days (Lagos)", () => {
    expect(localDayStartUtc(new Date("2026-11-03T22:59:00Z"), "Africa/Lagos").toISOString()).toBe("2026-11-02T23:00:00.000Z");
    expect(localDayStartUtc(new Date("2026-11-03T23:01:00Z"), "Africa/Lagos").toISOString()).toBe("2026-11-03T23:00:00.000Z");
  });

  it("across a DST change (New York, 1 Nov 2026 — the day is 25 hours long)", () => {
    expect(localDayStartUtc(new Date("2026-11-01T20:00:00Z"), "America/New_York").toISOString()).toBe("2026-11-01T04:00:00.000Z");
    expect(localDayStartUtc(new Date("2026-11-02T20:00:00Z"), "America/New_York").toISOString()).toBe("2026-11-02T05:00:00.000Z");
  });
});

describe("reading today, from what already exists — and failing CLOSED", () => {
  const now = new Date("2026-11-03T12:00:00Z"); // 13:00 in Lagos
  const world = () =>
    fakeDb({
      notification_campaign_sends: [],
      notifications: [],
      streaks: [{ user_id: U, current_streak: 0, last_activity_date: "2026-11-03" }],
    });

  it("nothing yet: a campaign may go", async () => {
    const db = world();
    expect(campaignAllowedToday(await readEngagementToday(db.client() as never, U, now, "Africa/Lagos"))).toEqual({ allowed: true });
  });

  it("push AND email of the same campaign count once; a second campaign the same day is held", async () => {
    const db = world();
    db.tables.notification_campaign_sends!.push(
      { user_id: U, campaign_key: "come_back_2d", channel: "push", status: "sent", sent_at: "2026-11-03T08:00:00.000Z" },
      { user_id: U, campaign_key: "come_back_2d", channel: "email", status: "sent", sent_at: "2026-11-03T08:00:01.000Z" },
    );
    const t = await readEngagementToday(db.client() as never, U, now, "Africa/Lagos");
    expect(t.campaignsSent).toBe(1);
    expect(campaignAllowedToday(t)).toEqual({ allowed: false, reason: "campaign_sent_today" });
  });

  it("yesterday's campaign (before THEIR midnight) does not count today; failed or skipped sends never count", async () => {
    const db = world();
    db.tables.notification_campaign_sends!.push(
      { user_id: U, campaign_key: "come_back_2d", channel: "push", status: "sent", sent_at: "2026-11-02T22:30:00.000Z" }, // 23:30 Lagos, yesterday
      { user_id: U, campaign_key: "come_back_5d", channel: "push", status: "failed", sent_at: null },
      { user_id: U, campaign_key: "come_back_5d", channel: "email", status: "skipped", sent_at: null },
    );
    expect((await readEngagementToday(db.client() as never, U, now, "Africa/Lagos")).campaignsSent).toBe(0);
  });

  it("chat reminders are social: a chat reminder sent today does not use up the campaign day", async () => {
    const db = world();
    db.tables.notification_campaign_sends!.push({ user_id: U, campaign_key: "chat_reminder_48h", channel: "push", status: "sent", sent_at: "2026-11-03T09:00:00.000Z" });
    expect(campaignAllowedToday(await readEngagementToday(db.client() as never, U, now, "Africa/Lagos"))).toEqual({ allowed: true });
  });

  it("a streak reminder inside the last 5 hours holds the campaign; one owed later does not", async () => {
    const db = world();
    db.tables.notifications!.push({ id: "n1", user_id: U, type: "streak_reminder", created_at: new Date(now.getTime() - 60 * 60 * 1000).toISOString() });
    expect(campaignAllowedToday(await readEngagementToday(db.client() as never, U, now, "Africa/Lagos"))).toEqual({ allowed: false, reason: "streak_sent_today" });
    const db2 = world();
    db2.tables.streaks![0] = { user_id: U, current_streak: 6, last_activity_date: "2026-11-02" };
    expect(campaignAllowedToday(await readEngagementToday(db2.client() as never, U, now, "Africa/Lagos"))).toEqual({ allowed: true });
  });

  it("a campaign sent 6 hours ago no longer holds the next one (the window is 5 hours)", async () => {
    const db = world();
    db.tables.notification_campaign_sends!.push({ user_id: U, campaign_key: "come_back_5d", status: "sent", sent_at: new Date(now.getTime() - 6 * 60 * 60 * 1000).toISOString() });
    expect(campaignAllowedToday(await readEngagementToday(db.client() as never, U, now, "Africa/Lagos"))).toEqual({ allowed: true });
    db.tables.notification_campaign_sends!.push({ user_id: U, campaign_key: "come_back_10d", status: "sent", sent_at: new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString() });
    expect(campaignAllowedToday(await readEngagementToday(db.client() as never, U, now, "Africa/Lagos"))).toEqual({ allowed: false, reason: "campaign_sent_today" });
  });

  it("a failed read never lets a campaign through", async () => {
    const db = world();
    db.failOn.notification_campaign_sends = "connection reset";
    expect(campaignAllowedToday(await readEngagementToday(db.client() as never, U, now, "Africa/Lagos")).allowed).toBe(false);
  });
});

describe("important notifications keep their own rules — the cap cannot touch them", () => {
  const settings = { ...DEFAULT_NOTIFICATION_SETTINGS, quietHoursEnabled: true, quietHoursStartUtc: 22, quietHoursEndUtc: 8 };
  const at = (priority: "critical" | "high" | "medium" | "low", category: "security" | "social" | "system", quietHour: number) =>
    decideDelivery({ priority, category, settings, hold: { holds: false }, quietHour, favorite: false, overCap: false });

  it("quiet hours HOLD a campaign push (low) but never a security alert (critical) or a message (high)", () => {
    expect(at("low", "system", 23).decision).toBe("held");
    expect(at("critical", "security", 23).decision).toBe("push");
    expect(at("high", "social", 23).decision).toBe("push");
  });

  it("campaigns only send in the member's local daytime window", () => {
    expect(inLocalWindow(new Date("2026-11-03T12:00:00Z"), "Africa/Lagos", 10, 20)).toBe(true);
    expect(inLocalWindow(new Date("2026-11-03T21:00:00Z"), "Africa/Lagos", 10, 20)).toBe(false);
  });

  it("the cap module counts only campaigns and streak pushes: it reads no social, security or payment type", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("lib/notifications/campaigns/daily-cap.ts", "utf8");
    expect(src).toContain('const STREAK_PUSH_TYPES = ["streak_reminder", "streak_lost"] as const;');
    expect(src).not.toMatch(/"(message|mention|comment|security_[a-z_]+|payment_successful|chat_reminder)"/);
  });
});

describe("up to 3 a day, each a different category, never two within 5 hours (owner, 2026-11-05)", () => {
  const base = { campaignsSent: 0, streakPushes: 0, streakDue: false };
  it("a third different category in a day is allowed; a fourth is not", () => {
    expect(campaignAllowedToday({ ...base, sentToday: 2, familiesToday: ["come_back", "discover_unexplored"] }, "onboarding_discover")).toEqual({ allowed: true });
    expect(campaignAllowedToday({ ...base, sentToday: 3, familiesToday: ["come_back", "discover_unexplored", "onboarding_discover"] }, "discover_after_ai")).toEqual({ allowed: false, reason: "daily_limit" });
  });
  it("the same category twice in a day is not — the come-back bands are one category", () => {
    expect(campaignAllowedToday({ ...base, sentToday: 1, familiesToday: ["come_back"] }, "come_back_10d")).toEqual({ allowed: false, reason: "category_sent_today" });
  });
  it("still never two within 5 hours", () => {
    expect(campaignAllowedToday({ ...base, campaignsSent: 1, sentToday: 1, familiesToday: ["come_back"] }, "discover_unexplored")).toEqual({ allowed: false, reason: "campaign_sent_today" });
  });
});
