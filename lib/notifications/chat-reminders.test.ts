import { beforeEach, describe, expect, it, vi } from "vitest";

// owner, 2026-11-06: activity EMAIL is off until the member turns it on. These tests are about the engine, so their member has.
const EMAIL_ON = { onboarding: { push: true, email: true }, feature_tips: { push: true, email: true }, come_back: { push: true, email: true }, chat_reminders: { push: true, email: true } };

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/*
  The 48-hour unread chat reminder runner (Phase 2), end to end over an in-memory database: candidate discovery,
  the per-candidate facts, the 0322 ledger claim, the recheck before delivery and each channel's record. Push and
  email are recorders with an outcome each test can set — nothing leaves the test.
*/

let db: FakeDb;
type PushOutcome = { decision: string; reasons: string[]; devices: number; accepted: number };
const pushes: { userId: string; title: string; body: string; url?: string; record: unknown; priority: string; category: string }[] = [];
const emails: { userId: string; kind: string; subject: string }[] = [];
const ctas: string[] = [];
const outcome = { push: { decision: "push", reasons: [], devices: 1, accepted: 1 } as PushOutcome, email: "sent" as "sent" | "skipped" | "failed" };

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/notifications/smart-delivery", () => ({
  sendSmartPush: async (userId: string, p: { title: string; body: string; url?: string }, priority: string, category: string, record: unknown) => {
    pushes.push({ userId, title: p.title, body: p.body, url: p.url, record, priority, category });
    return outcome.push;
  },
}));
vi.mock("@/lib/email/member-email", () => ({
  emailMember: async (userId: string, opts: { subject: string; ctaPath?: string }, kind: string) => {
    emails.push({ userId, kind, subject: opts.subject });
    ctas.push(opts.ctaPath ?? "");
    return outcome.email;
  },
}));

const { runChatReminders, pushOutcome, MAX_ATTEMPTS } = await import("./chat-reminders");

const NOW = new Date("2026-11-03T12:00:00Z");
const hoursAgo = (h: number, from = NOW) => new Date(from.getTime() - h * 3_600_000).toISOString();
const later = (h: number) => new Date(NOW.getTime() + h * 3_600_000);
const R = "r0000000-0000-4000-8000-000000000001"; // recipient
const S = "s0000000-0000-4000-8000-000000000002"; // sender
const T = "t0000000-0000-4000-8000-000000000003"; // a third group member
const DM = "c0000000-0000-4000-8000-00000000000d";
const GR = "c0000000-0000-4000-8000-00000000000g";
const LEDGER = "notification_campaign_sends";

function world(opts: { campaign?: Record<string, unknown> | null; messageAt?: number } = {}) {
  const at = hoursAgo(opts.messageAt ?? 50);
  db = fakeDb({
    notification_campaigns: opts.campaign === null ? [] : [{ key: "chat_reminder_48h", status: "active", channels: ["push", "email"], ...opts.campaign }],
    conversations: [{ id: DM, type: "direct", user_low: R, user_high: S, title: null, last_message_at: at, last_sender_id: S }],
    conversation_members: [
      { conversation_id: DM, user_id: R, muted: false, archived: false, hidden_at: null, left_at: null, last_read_at: null },
      { conversation_id: DM, user_id: S, muted: false, archived: false, hidden_at: null, left_at: null, last_read_at: null },
    ],
    messages: [{ id: "m1", conversation_id: DM, sender_id: S, body: "hi", created_at: at, read_at: null, deleted_at: null }],
    notifications: [],
    follows: [{ follower_id: R, following_id: S }], // R follows S: an ordinary chat, not a message request
    friendships: [],
    blocks: [],
    user_restrictions: [],
    notification_settings: [{ user_id: R, engagement_prefs: EMAIL_ON }],
    push_subscriptions: [{ id: "sub1", user_id: R }],
    profiles: [
      { id: R, email: "r@example.com", handle: "rae" },
      { id: S, email: "s@example.com", display_name: "Sam", handle: "sam" },
      { id: T, email: "t@example.com", handle: "tee" },
    ],
    [LEDGER]: [],
  });
  db.unique[LEDGER] = [["campaign_key", "user_id", "channel", "ref", "anchor"]];
}
const ledger = () => db.tables[LEDGER]!;
const byChannel = (c: string) => ledger().filter((r) => r.channel === c);
const run = (now = NOW) => runChatReminders({ now, db: db.client() as never });

beforeEach(() => {
  pushes.length = 0;
  emails.length = 0;
  outcome.push = { decision: "push", reasons: [], devices: 1, accepted: 1 };
  outcome.email = "sent";
});

describe("off until an admin turns it on", () => {
  it("no campaign row: reads one row, sends nothing, writes nothing", async () => {
    world({ campaign: null });
    const r = await run();
    expect(r.active).toBe(false);
    expect(pushes).toEqual([]);
    expect(emails).toEqual([]);
    expect(db.writes).toEqual([]);
  });

  it("a draft or paused row is not active either", async () => {
    for (const status of ["draft", "paused", "archived"]) {
      world({ campaign: { status } });
      expect((await run()).active, status).toBe(false);
      expect(pushes).toEqual([]);
    }
  });

  it("a database before 0322 (no campaigns table) does nothing", async () => {
    world();
    db.failOn.notification_campaigns = 'relation "public.notification_campaigns" does not exist';
    expect((await run()).active).toBe(false);
    expect(pushes).toEqual([]);
  });

  it("the admin's row may narrow the channels", async () => {
    world({ campaign: { channels: ["email"] } });
    await run();
    expect(pushes).toEqual([]);
    expect(emails.map((e) => e.userId)).toEqual([R]);
  });
});

describe("when a direct chat is due", () => {
  it("before 48 hours: no reminder", async () => {
    world({ messageAt: 47 });
    await run();
    expect(pushes).toEqual([]);
    expect(emails).toEqual([]);
  });

  it("at 48 hours and after: push AND email, social, medium, the sender's name, never the message text", async () => {
    world({ messageAt: 48 });
    const r = await run();
    expect(r).toMatchObject({ active: true, due: 1, sent: { push: 1, email: 1 } });
    expect(pushes).toHaveLength(1);
    expect(pushes[0]).toMatchObject({ userId: R, title: "Sam", url: `/messages/${DM}`, priority: "medium", category: "social", record: { type: "chat_reminder", actorId: S, conversationId: DM } });
    expect(JSON.stringify(pushes[0])).not.toContain("hi");
    expect(emails).toEqual([{ userId: R, kind: "chat_reminder", subject: "Sam is waiting for your reply" }]);
    expect(ledger().map((x) => [x.channel, x.status, x.ref, x.anchor]).sort()).toEqual([
      ["email", "sent", DM, hoursAgo(48)],
      ["push", "sent", DM, hoursAgo(48)],
    ]);
  });

  it("a secret chat links to the secret thread", async () => {
    world();
    db.tables.conversations![0]!.type = "secret";
    await run();
    expect(pushes[0]!.url).toBe(`/messages/secret/${DM}`);
  });

  it("🔴 repeated hourly runs across the whole window send nothing more (one anchor, one ledger key)", async () => {
    world({ messageAt: 48 });
    await run();
    for (const h of [0, 1, 2, 10, 23]) await run(later(h));
    expect(pushes).toHaveLength(1);
    expect(emails).toHaveLength(1);
    expect(ledger()).toHaveLength(2);
  });

  it("newer unread messages join the same batch: no second reminder for them", async () => {
    world({ messageAt: 50 });
    await run();
    db.tables.messages!.push({ id: "m2", conversation_id: DM, sender_id: S, body: "?", created_at: hoursAgo(1), read_at: null, deleted_at: null });
    db.tables.conversations![0]!.last_message_at = hoursAgo(1);
    await run(later(48));
    expect(pushes).toHaveLength(1);
  });
});

describe("never reminded", () => {
  const none = async () => {
    await run();
    expect(pushes).toEqual([]);
    expect(emails).toEqual([]);
  };

  it("the message was read", async () => {
    world();
    db.tables.messages![0]!.read_at = hoursAgo(10);
    await none();
  });

  it("the recipient replied after it", async () => {
    world();
    db.tables.messages!.push({ id: "m9", conversation_id: DM, sender_id: R, body: "ok", created_at: hoursAgo(40), read_at: null, deleted_at: null });
    await none();
  });

  it("the chat is muted", async () => {
    world();
    db.tables.conversation_members![0]!.muted = true;
    await none();
  });

  it("the chat is archived (D5)", async () => {
    world();
    db.tables.conversation_members![0]!.archived = true;
    await none();
  });

  it("the chat is hidden (hidden after its last activity)", async () => {
    world();
    db.tables.conversation_members![0]!.hidden_at = hoursAgo(20);
    await none();
  });

  it("the message was deleted", async () => {
    world();
    db.tables.messages![0]!.deleted_at = hoursAgo(30);
    await none();
  });

  it("the conversation was deleted", async () => {
    world();
    db.tables.conversations = [];
    await none();
  });

  it("a block either way, or a messaging restriction", async () => {
    world();
    db.tables.blocks!.push({ blocker_id: S, blocked_id: R });
    await none();
    world();
    db.tables.user_restrictions!.push({ restrictor_id: R, restricted_id: S, scope: "messaging" });
    await none();
  });

  it("a message request that was never accepted (no follow, no friendship, no reply)", async () => {
    world();
    db.tables.follows = [];
    await none();
  });
});

describe("group chats — only a message that mentions them", () => {
  function group(opts: { mention?: boolean; left?: boolean; readAt?: string | null } = {}) {
    world();
    const at = hoursAgo(50);
    db.tables.conversations!.push({ id: GR, type: "group", title: "Weekend plans", user_low: null, user_high: null, last_message_at: at });
    db.tables.conversation_members!.push(
      { conversation_id: GR, user_id: R, muted: false, archived: false, hidden_at: null, left_at: opts.left ? hoursAgo(5) : null, last_read_at: opts.readAt ?? null },
      { conversation_id: GR, user_id: S, muted: false, archived: false, hidden_at: null, left_at: null, last_read_at: null },
      { conversation_id: GR, user_id: T, muted: false, archived: false, hidden_at: null, left_at: null, last_read_at: null },
    );
    db.tables.messages!.push({ id: "g1", conversation_id: GR, sender_id: S, body: "plans?", created_at: at, read_at: null, deleted_at: null });
    if (opts.mention) db.tables.notifications!.push({ id: "n1", user_id: R, actor_id: S, type: "message_mention", conversation_id: GR, message_id: "g1", created_at: at });
    // the direct chat is read, so only the group is in play
    db.tables.messages![0]!.read_at = hoursAgo(49);
  }

  it("a group message without a mention: nobody is reminded", async () => {
    group();
    await run();
    expect(pushes).toEqual([]);
  });

  it("a group message that mentions them: reminded, about the group", async () => {
    group({ mention: true });
    await run();
    expect(pushes.map((p) => [p.userId, p.title, p.body])).toEqual([[R, "Sam", "Mentioned you in Weekend plans. You have not read it yet."]]);
    expect(emails.map((e) => e.subject)).toEqual(["Sam mentioned you on Frenz"]);
    expect(ledger().every((x) => x.ref === GR)).toBe(true);
  });

  it("they left the group: no reminder", async () => {
    group({ mention: true, left: true });
    await run();
    expect(pushes).toEqual([]);
  });

  it("they read the group after the mention: no reminder", async () => {
    group({ mention: true, readAt: hoursAgo(30) });
    await run();
    expect(pushes).toEqual([]);
  });
});

describe("channels — the member's choice, each recorded on its own", () => {
  const prefs = (chat_reminders: { push: boolean; email: boolean }) => {
    db.tables.notification_settings = [{ user_id: R, engagement_prefs: { chat_reminders } }];
  };

  it("push only", async () => {
    world();
    prefs({ push: true, email: false });
    await run();
    expect(pushes).toHaveLength(1);
    expect(emails).toEqual([]);
    expect(byChannel("email")[0]).toMatchObject({ status: "skipped", reason: "member_choice" });
  });

  it("push is not a choice (owner, 2026-11-06): a stored push:false from before is ignored, the push still goes", async () => {
    world();
    prefs({ push: false, email: true });
    await run();
    expect(pushes).toHaveLength(1);
    expect(emails).toHaveLength(1);
  });

  it("🔴 a member who never chose gets the push and NO email (owner, 2026-11-06: email off until they turn it on)", async () => {
    world();
    db.tables.notification_settings = [];
    await run();
    expect(pushes).toHaveLength(1);
    expect(emails).toEqual([]);
    expect(byChannel("email")[0]).toMatchObject({ status: "skipped", reason: "member_choice" });
  });

  it("both — and a push subscription never suppresses the email", async () => {
    world();
    prefs({ push: true, email: true });
    await run();
    expect(pushes).toHaveLength(1);
    expect(emails).toHaveLength(1);
  });

  it("a stored 'neither' from before still pushes: only the email is the member's choice", async () => {
    world();
    prefs({ push: false, email: false });
    await run();
    expect(pushes).toHaveLength(1);
    expect(emails).toEqual([]);
    expect(byChannel("email")[0]).toMatchObject({ status: "skipped", reason: "member_choice" });
  });

  it("social, not marketing: an explicit marketing NO and an unknown age do not stop it", async () => {
    world();
    db.tables.notification_settings![0]!.marketing_email = false;
    await run();
    expect(pushes).toHaveLength(1);
    expect(emails).toHaveLength(1);
  });

  it("quiet hours / Do Not Disturb: the push is HELD (recorded as such), the email still goes", async () => {
    world();
    outcome.push = { decision: "held", reasons: ["quiet_hours"], devices: 0, accepted: 0 };
    await run();
    expect(byChannel("push")[0]).toMatchObject({ status: "skipped", reason: "held" });
    expect(byChannel("email")[0]).toMatchObject({ status: "sent" });
  });

  it("🔴 one channel failing never marks the other delivered — and only the failed one is retried, without a second in-app row", async () => {
    world();
    outcome.push = { decision: "push", reasons: [], devices: 1, accepted: 0 }; // the push service refused
    await run();
    expect(byChannel("push")[0]).toMatchObject({ status: "failed", reason: "push_rejected", attempts: 1 });
    expect(byChannel("email")[0]).toMatchObject({ status: "sent" });
    outcome.push = { decision: "push", reasons: [], devices: 1, accepted: 1 };
    await run(later(1));
    expect(byChannel("push")[0]).toMatchObject({ status: "sent", attempts: 2 });
    expect(pushes).toHaveLength(2);
    expect(pushes[1]!.record).toBe("already-recorded");
    expect(emails).toHaveLength(1);
  });

  it("a failing email is retried at most MAX_ATTEMPTS times, then left visible as failed", async () => {
    world();
    outcome.email = "failed";
    for (let h = 0; h < MAX_ATTEMPTS + 3; h++) await run(later(h));
    expect(emails).toHaveLength(MAX_ATTEMPTS);
    expect(byChannel("email")[0]).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS });
    expect(pushes).toHaveLength(1);
  });

  it("🔴 rechecked immediately before delivery: read between the claim and the send → closed as skipped, nothing sent", async () => {
    world();
    const client = db.client() as { from: (t: string) => Record<string, (...a: unknown[]) => unknown> };
    let flipped = false;
    const wrapped = {
      from: (t: string) => {
        const b = client.from(t);
        if (t !== LEDGER) return b;
        // the member opens the chat at the very moment the run CLAIMS (the ledger insert) — after every earlier read
        const upsert = b.upsert!.bind(b);
        b.upsert = (...a: unknown[]) => {
          if (!flipped) {
            flipped = true;
            db.tables.messages![0]!.read_at = NOW.toISOString();
          }
          return upsert(...a);
        };
        return b;
      },
    };
    await runChatReminders({ now: NOW, db: wrapped as never });
    expect(pushes).toEqual([]);
    expect(emails).toEqual([]);
    expect(ledger().map((x) => [x.status, x.reason])).toEqual([
      ["skipped", "recheck_read"],
      ["skipped", "recheck_read"],
    ]);
  });
});

describe("Phase 3 — the email's button is the signed click link of ITS OWN ledger row", () => {
  it("the email links /api/n/<that row's id>.<signature>, which verifies back to the email row; without a key, the chat directly", async () => {
    world();
    ctas.length = 0;
    await run();
    expect(ctas).toEqual([`/messages/${DM}`]); // no key configured in this test file: the plain link
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key-for-hmac-derivation";
    try {
      world();
      ctas.length = 0;
      await run();
      const { verifyClickToken } = await import("./campaigns/click");
      const emailRow = byChannel("email")[0]!;
      expect(ctas[0]).toMatch(/^\/api\/n\//);
      expect(verifyClickToken(ctas[0]!.replace("/api/n/", ""))).toBe(emailRow.id);
    } finally {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    }
  });
});

describe("pushOutcome — only an ACCEPTED push is 'sent'", () => {
  it("maps every Attention Engine decision", () => {
    expect(pushOutcome({ decision: "push", reasons: [], devices: 2, accepted: 1 })).toEqual({ status: "sent", reason: null });
    expect(pushOutcome({ decision: "push", reasons: [], devices: 0, accepted: 0 })).toEqual({ status: "skipped", reason: "no_device" });
    expect(pushOutcome({ decision: "push", reasons: [], devices: 2, accepted: 0 })).toEqual({ status: "failed", reason: "push_rejected" });
    expect(pushOutcome({ decision: "held", reasons: [], devices: 0, accepted: 0 })).toEqual({ status: "skipped", reason: "held" });
    expect(pushOutcome({ decision: "in_app", reasons: [], devices: 0, accepted: 0 })).toEqual({ status: "skipped", reason: "in_app_only" });
    expect(pushOutcome(null)).toEqual({ status: "failed", reason: "push_error" });
  });
});
