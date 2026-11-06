import { beforeEach, describe, expect, it, vi } from "vitest";

// owner, 2026-11-06: activity EMAIL is off until the member turns it on. These tests are about the engine, so their member has.
const EMAIL_ON = { onboarding: { push: true, email: true }, feature_tips: { push: true, email: true }, come_back: { push: true, email: true }, chat_reminders: { push: true, email: true } };

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/*
  Phase 4: the marketing campaign sender, end to end over an in-memory database. Push and email are recorders with
  an outcome each test sets — nothing leaves the test. Pinned: it does nothing until a campaign is active and inside
  its dates; the age (D2), window, daily-cap and channel rules; the ledger makes a second send impossible; no blind
  email retry; a refused push is retried without a second Notification Center row; a cap race yields.
*/

let db: FakeDb;
type PushOutcome = { decision: string; reasons: string[]; devices: number; accepted: number };
const pushes: { userId: string; title: string; url?: string; tag?: string; priority: string; category: string; record: unknown }[] = [];
const emails: { userId: string; kind: string; subject: string; image?: unknown }[] = [];
const outcome = { push: { decision: "push", reasons: [], devices: 1, accepted: 1 } as PushOutcome, email: "sent" as "sent" | "skipped" | "failed", delayMs: 0 };

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/notifications/smart-delivery", () => ({
  sendSmartPush: async (userId: string, p: { title: string; url?: string; tag?: string }, priority: string, category: string, record: unknown) => {
    if (outcome.delayMs) await new Promise((r) => setTimeout(r, outcome.delayMs));
    pushes.push({ userId, title: p.title, url: p.url, tag: p.tag, priority, category, record });
    return outcome.push;
  },
}));
vi.mock("@/lib/email/member-email", () => ({
  emailMember: async (userId: string, opts: { subject: string; image?: unknown }, kind: string) => {
    emails.push({ userId, kind, subject: opts.subject, image: opts.image });
    return outcome.email;
  },
}));

const { runCampaigns, rotatingStart, campaignTag } = await import("./runner");
const { MAX_ATTEMPTS } = await import("../chat-reminders");

const NOW = new Date("2026-11-03T12:00:00Z"); // 13:00 in Lagos
const LEDGER = "notification_campaign_sends";
const KEY = "c_come_back_abc123";
const A = "1a000000-0000-4000-8000-000000000001";
const B = "8b000000-0000-4000-8000-000000000002";
const M = "f0000000-0000-4000-8000-000000000003";

const CONTENT = {
  v: 1,
  custom: true,
  name: "Come back",
  description: "",
  type: "come_back",
  audience: "inactive_2d",
  email: { subject: "We kept your spot", heading: "Come back to Frenz", body: "New things are waiting for you on Frenz.", ctaLabel: "Open Frenz", ctaPath: "/home", image: null },
  push: { title: "We miss you", body: "New things are waiting.", url: "/home" },
  startsAt: "2026-11-01T00:00:00.000Z",
  endsAt: null,
};

function member(id: string, o: { age?: string | null; lastActive?: string; tz?: string; streak?: number; device?: boolean } = {}) {
  db.tables.profiles!.push({ id, created_at: "2026-09-01T00:00:00.000Z", email: `${id.slice(0, 4)}@example.com`, is_suspended: false, deletion_requested_at: null });
  db.tables.streaks!.push({ user_id: id, timezone: o.tz ?? "Africa/Lagos", last_activity_date: o.lastActive ?? "2026-10-31", current_streak: o.streak ?? 0 });
  if (o.age !== null) db.tables.age_checks!.push({ user_id: id, result: o.age ?? "adult", eligible_on: null });
  if (o.device !== false) db.tables.push_subscriptions!.push({ id: `sub-${id}`, user_id: id });
  db.tables.notification_settings!.push({ user_id: id, engagement_prefs: EMAIL_ON });
}

function world(campaign: Record<string, unknown> | null = {}) {
  db = fakeDb({
    notification_campaigns: campaign === null ? [] : [{ key: KEY, status: "active", channels: ["push", "email"], content: CONTENT, segment: {}, local_window_start: 10, local_window_end: 20, updated_at: "2026-11-01T00:00:00.000Z", ...campaign }],
    profiles: [],
    streaks: [],
    age_checks: [],
    push_subscriptions: [],
    notification_settings: [],
    notifications: [],
    push_delivery_log: [],
    [LEDGER]: [],
  });
  db.unique[LEDGER] = [["campaign_key", "user_id", "channel", "ref", "anchor"]];
}
const ledger = () => db.tables[LEDGER]!;
const run = (now = NOW) => runCampaigns({ now, db: db.client() as never });

beforeEach(() => {
  pushes.length = 0;
  emails.length = 0;
  outcome.push = { decision: "push", reasons: [], devices: 1, accepted: 1 };
  outcome.email = "sent";
  outcome.delayMs = 0;
});

describe("off until an admin activates", () => {
  it("no active campaign: nothing is read beyond the campaigns, nothing sent, nothing written", async () => {
    world(null);
    member(A);
    expect(await run()).toMatchObject({ active: 0, campaigns: [] });
    expect(pushes.length + emails.length).toBe(0);
    expect(db.writes).toEqual([]);
  });

  it("a draft, a paused, an archived, a not-yet-started and an ended campaign send nothing", async () => {
    for (const c of [{ status: "draft" }, { status: "paused" }, { status: "archived" }, { content: { ...CONTENT, startsAt: "2026-11-05T00:00:00.000Z" } }, { content: { ...CONTENT, endsAt: "2026-11-02T00:00:00.000Z" } }]) {
      world(c);
      member(A);
      await run();
      expect(pushes.length + emails.length, JSON.stringify(c)).toBe(0);
      expect(ledger()).toEqual([]);
    }
  });
});

describe("an active campaign", () => {
  it("sends push AND email to a confirmed adult in their band, inside their window — push LOW, `system`, tagged", async () => {
    world();
    member(A);
    const r = await run();
    expect(r.campaigns[0]).toMatchObject({ key: KEY, due: 1, sent: { push: 1, email: 1 } });
    expect(pushes).toEqual([expect.objectContaining({ userId: A, title: "We miss you", url: "/home", tag: campaignTag(KEY), priority: "low", category: "system", record: { type: "come_back" } })]);
    expect(emails).toEqual([expect.objectContaining({ userId: A, kind: "come_back", subject: "We kept your spot" })]);
    expect(ledger().map((l) => [l.channel, l.status])).toEqual([
      ["push", "sent"],
      ["email", "sent"],
    ]);
  });

  it("🔴 a second run, or an overlapping one, sends nothing again (the ledger key)", async () => {
    world();
    member(A);
    await Promise.all([run(), run()]);
    await run(new Date(NOW.getTime() + 3_600_000));
    expect(pushes).toHaveLength(1);
    expect(emails).toHaveLength(1);
  });

  // 2026-11-05 (owner, replacing D2): "everyone, no age difference"
  it("a known minor and a member whose age is unknown are reached like everyone else", async () => {
    world();
    member(A, { age: "minor" });
    member(B, { age: null });
    const r = await run();
    expect(pushes.length + emails.length).toBeGreaterThan(0);
    expect(r.campaigns[0]!.skipped.minor ?? 0).toBe(0);
    expect(r.campaigns[0]!.skipped.age_unknown ?? 0).toBe(0);
  });

  it("outside the member's own local window (07:00-23:00 at least) nothing is sent (Lagos 23:30)", async () => {
    world();
    member(A);
    const r = await run(new Date("2026-11-03T22:30:00Z"));
    expect(pushes.length + emails.length).toBe(0);
    expect(r.campaigns[0]!.skipped.outside_local_window).toBe(1);
  });

  it("D3: a member away 200 days is past 180 and is never sent anything", async () => {
    world({ content: { ...CONTENT, audience: "not_recent" } });
    member(A, { lastActive: "2026-04-17" });
    await run();
    expect(pushes.length + emails.length).toBe(0);
  });

  it("the daily cap: a streak push today, a streak owed today or another campaign today holds it", async () => {
    world();
    member(A);
    db.tables.notifications!.push({ id: "n1", user_id: A, type: "streak_lost", created_at: "2026-11-03T08:00:00.000Z" });
    member(B, { streak: 5, lastActive: "2026-11-02" });
    member(M);
    ledger().push({ id: "x1", campaign_key: "come_back_5d", user_id: M, channel: "push", ref: "", anchor: "a", status: "sent", sent_at: "2026-11-03T09:00:00.000Z", claimed_at: "2026-11-03T09:00:00.000Z" });
    await run();
    expect(pushes.length + emails.length).toBe(0);
  });

  it("push is not a choice (owner, 2026-11-06): a stored push:false is ignored, push AND the chosen email go", async () => {
    world();
    member(A);
    db.tables.notification_settings!.find((r) => r.user_id === A)!.engagement_prefs = { come_back: { push: false, email: true } };
    await run();
    expect(pushes).toHaveLength(1);
    expect(emails).toHaveLength(1);
  });

  it("🔴 a member who never turned the email on gets the push only (owner, 2026-11-06)", async () => {
    world();
    member(A);
    db.tables.notification_settings = [];
    await run();
    expect(pushes).toHaveLength(1);
    expect(emails).toHaveLength(0);
    expect(ledger().find((l) => l.channel === "email")).toMatchObject({ status: "skipped", reason: "member_choice" });
  });

  it("an explicit marketing NO stops the email but not the push (push never stands in for email, and vice versa)", async () => {
    world();
    member(A);
    db.tables.notification_settings!.find((r) => r.user_id === A)!.marketing_email = false;
    await run();
    expect(pushes).toHaveLength(1);
    expect(emails).toHaveLength(0);
    expect(ledger().find((l) => l.channel === "email")).toMatchObject({ status: "skipped", reason: "no_marketing_consent" });
  });

  it("🔴 a cap race: another campaign claimed this member today in a parallel run → this one yields, nothing sent", async () => {
    world();
    member(A);
    ledger().push({ id: "x2", campaign_key: "come_back_5d", user_id: A, channel: "push", ref: "", anchor: "b", status: "sending", claimed_at: "2026-11-03T11:59:00.000Z" });
    const r = await run();
    expect(pushes.length + emails.length).toBe(0);
    expect(r.campaigns[0]!.skipped.cap_race).toBe(1);
    expect(ledger().filter((l) => l.campaign_key === KEY).map((l) => l.status)).toEqual(["skipped", "skipped"]);
  });
});

describe("failures", () => {
  it("🔴 no blind email retry: an unclear email result is kept for review at the attempt ceiling and never resent", async () => {
    world();
    member(A);
    outcome.email = "failed";
    await run();
    expect(ledger().find((l) => l.channel === "email")).toMatchObject({ status: "failed", reason: "email_unverified", attempts: MAX_ATTEMPTS });
    outcome.email = "sent";
    await run(new Date(NOW.getTime() + 3_600_000));
    expect(emails).toHaveLength(1);
  });

  it("a push every device refused is retried by a later run, without a second Notification Center row", async () => {
    world();
    member(A);
    outcome.push = { decision: "push", reasons: [], devices: 1, accepted: 0 };
    await run();
    expect(ledger().find((l) => l.channel === "push")).toMatchObject({ status: "failed", reason: "push_rejected" });
    outcome.push = { decision: "push", reasons: [], devices: 1, accepted: 1 };
    await run(new Date(NOW.getTime() + 3_600_000));
    expect(pushes).toHaveLength(2);
    expect(pushes[1]!.record).toBe("already-recorded");
    expect(ledger().find((l) => l.channel === "push")).toMatchObject({ status: "sent", attempts: 2 });
  });

  it("a stuck claim is settled from its OWN tag's delivery evidence before new work", async () => {
    world();
    ledger().push({ id: "s1", campaign_key: KEY, user_id: A, channel: "push", ref: "", anchor: "2026-10-30", status: "sending", attempts: 1, claimed_at: "2026-11-03T10:00:00.000Z" });
    db.tables.push_delivery_log!.push({ user_id: A, tag: campaignTag(KEY), status: "sent", created_at: "2026-11-03T10:00:05.000Z" });
    const r = await run();
    expect(r.campaigns[0]!.recovered).toEqual({ reconciled: 1, reopened: 0, retained: 0 });
    expect(ledger()[0]).toMatchObject({ status: "sent", reason: "reconciled" });
  });
});

describe("bounded scanning", () => {
  it("the start point moves every hour, and a scan wraps round so every member is read", async () => {
    expect(rotatingStart(NOW, KEY)).not.toBe(rotatingStart(new Date(NOW.getTime() + 3_600_000), KEY));
    world();
    for (const id of [A, B, M]) member(id);
    const r = await run();
    expect(r.campaigns[0]!.scanned).toBe(3);
    expect(new Set(pushes.map((p) => p.userId))).toEqual(new Set([A, B, M]));
  });

  it("a built-in marketing campaign activated by its row sends its reviewed copy; the chat reminder is never run here", async () => {
    world({ key: "come_back_2d", content: {} });
    db.tables.notification_campaigns!.push({ key: "chat_reminder_48h", status: "active", channels: ["push"], content: {}, segment: {} });
    member(A);
    const r = await run();
    expect(r.active).toBe(1);
    expect(r.campaigns.map((x) => x.key)).toEqual(["come_back_2d"]);
    expect(pushes).toHaveLength(1);
  });

  it("🔴 a slow first campaign cannot use the whole run — every active campaign gets its turn (owner, 2026-11-05: only come_back_10d had ever sent)", async () => {
    world({ key: "a_first_slow" });
    db.tables.notification_campaigns!.push({ key: "z_second", status: "active", channels: ["push", "email"], content: CONTENT, segment: {}, local_window_start: 10, local_window_end: 20, updated_at: "2026-11-01T00:00:00.000Z" });
    for (let i = 0; i < 40; i++) member(`${i.toString(16).padStart(2, "0")}000000-0000-4000-8000-0000000000aa`);
    outcome.delayMs = 60;
    const r = await runCampaigns({ now: NOW, db: db.client() as never, budgetMs: 900 });
    expect(r.campaigns.map((c) => c.key).sort()).toEqual(["a_first_slow", "z_second"]);
    expect(r.campaigns.every((c) => c.scanned > 0)).toBe(true);
  });
});
