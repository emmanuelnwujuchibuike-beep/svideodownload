import { beforeEach, describe, expect, it, vi } from "vitest";

// owner, 2026-11-06: activity EMAIL is off until the member turns it on. These tests are about the engine, so their member has.
const EMAIL_ON = { onboarding: { push: true, email: true }, feature_tips: { push: true, email: true }, come_back: { push: true, email: true }, chat_reminders: { push: true, email: true } };

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/*
  Phase 3 — stuck claims and concurrent runs. A run that dies between claiming a send and recording it leaves the
  ledger row in 'sending'. Such rows are settled from EVIDENCE only (push_delivery_log for a push; there is none for
  an email), never by blindly resending; each channel alone; each row once even when two runs recover together.
  Push and email are recorders — nothing leaves the test.
*/

let db: FakeDb;
const pushes: { userId: string; record: unknown }[] = [];
const emails: string[] = [];

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/notifications/smart-delivery", () => ({
  sendSmartPush: async (userId: string, _p: unknown, _pr: string, _c: string, record: unknown) => {
    pushes.push({ userId, record });
    return { decision: "push", reasons: [], devices: 1, accepted: 1 };
  },
}));
vi.mock("@/lib/email/member-email", () => ({ emailMember: async (userId: string) => (emails.push(userId), "sent") }));

const { runChatReminders, recoverStaleClaims, staleVerdict, STALE_CLAIM_MS, MAX_ATTEMPTS } = await import("./chat-reminders");

const NOW = new Date("2026-11-03T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const R = "r0000000-0000-4000-8000-000000000001";
const S = "s0000000-0000-4000-8000-000000000002";
const DM = "c0000000-0000-4000-8000-00000000000d";
const LEDGER = "notification_campaign_sends";
const ANCHOR = ago(50 * 3_600_000);

function world() {
  db = fakeDb({
    notification_campaigns: [{ key: "chat_reminder_48h", status: "active", channels: ["push", "email"] }],
    conversations: [{ id: DM, type: "direct", user_low: R, user_high: S, title: null, last_message_at: ANCHOR }],
    conversation_members: [
      { conversation_id: DM, user_id: R, muted: false, archived: false, hidden_at: null, left_at: null, last_read_at: null },
      { conversation_id: DM, user_id: S, muted: false, archived: false, hidden_at: null, left_at: null, last_read_at: null },
    ],
    messages: [{ id: "m1", conversation_id: DM, sender_id: S, created_at: ANCHOR, read_at: null, deleted_at: null }],
    notifications: [],
    follows: [{ follower_id: R, following_id: S }],
    friendships: [],
    blocks: [],
    user_restrictions: [],
    notification_settings: [{ user_id: R, engagement_prefs: EMAIL_ON }],
    push_subscriptions: [{ id: "sub1", user_id: R }],
    profiles: [{ id: R, email: "r@example.com" }, { id: S, display_name: "Sam" }],
    push_delivery_log: [],
    [LEDGER]: [],
  });
  db.unique[LEDGER] = [["campaign_key", "user_id", "channel", "ref", "anchor"]];
}
const stuck = (channel: "push" | "email", claimedAgoMs: number, attempts = 1) =>
  db.tables[LEDGER]!.push({ id: `stuck-${channel}`, campaign_key: "chat_reminder_48h", user_id: R, channel, ref: DM, anchor: ANCHOR, status: "sending", attempts, claimed_at: ago(claimedAgoMs), reason: null });
const rowOf = (channel: string) => db.tables[LEDGER]!.find((r) => r.channel === channel)!;
const log = (status: string, afterClaimMs: number, claimedAgoMs: number) =>
  db.tables.push_delivery_log!.push({ user_id: R, tag: `chat-reminder:${DM}`, status, created_at: new Date(NOW.getTime() - claimedAgoMs + afterClaimMs).toISOString() });
const run = () => runChatReminders({ now: NOW, db: db.client() as never });

beforeEach(() => {
  pushes.length = 0;
  emails.length = 0;
  world();
});

describe("what evidence means", () => {
  it("push: an accepted attempt = sent; only refusals = not delivered; nothing logged = UNKNOWN (never 'not sent')", () => {
    expect(staleVerdict("push", ["failed", "sent"])).toBe("sent");
    expect(staleVerdict("push", ["retried"])).toBe("sent");
    expect(staleVerdict("push", ["failed", "pruned"])).toBe("not_delivered");
    expect(staleVerdict("push", [])).toBe("unknown");
  });
  it("email: there is no per-send email log, so a dead run's email is always unknown", () => {
    expect(staleVerdict("email", ["sent"])).toBe("unknown");
  });
});

describe("settling stuck claims", () => {
  it("🔴 already delivered (the log says a device accepted it): marked sent — nothing is sent again", async () => {
    stuck("push", 20 * 60_000);
    log("sent", 2_000, 20 * 60_000);
    db.tables[LEDGER]!.push({ id: "e-sent", campaign_key: "chat_reminder_48h", user_id: R, channel: "email", ref: DM, anchor: ANCHOR, status: "sent", attempts: 1 });
    const r = await run();
    expect(r.recovered).toEqual({ reconciled: 1, reopened: 0, retained: 0 });
    expect(rowOf("push")).toMatchObject({ status: "sent", reason: "reconciled" });
    expect(pushes).toEqual([]);
    expect(emails).toEqual([]);
  });

  it("refused by the push service (only failures logged): reopened and retried ONCE — with no second Notification Center row", async () => {
    stuck("push", 20 * 60_000);
    log("failed", 2_000, 20 * 60_000);
    db.tables[LEDGER]!.push({ id: "e-sent", campaign_key: "chat_reminder_48h", user_id: R, channel: "email", ref: DM, anchor: ANCHOR, status: "sent", attempts: 1 });
    const r = await run();
    expect(r.recovered).toEqual({ reconciled: 0, reopened: 1, retained: 0 });
    expect(pushes).toEqual([{ userId: R, record: "already-recorded" }]);
    expect(rowOf("push")).toMatchObject({ status: "sent", attempts: 2 });
    expect(emails).toEqual([]);
  });

  it("🔴 uncertain (no evidence either way): KEPT for inspection as failed / stale_unverified — never resent", async () => {
    stuck("push", 20 * 60_000);
    stuck("email", 20 * 60_000);
    const r = await run();
    expect(r.recovered).toEqual({ reconciled: 0, reopened: 0, retained: 2 });
    for (const c of ["push", "email"]) expect(rowOf(c)).toMatchObject({ status: "failed", reason: "stale_unverified", attempts: MAX_ATTEMPTS });
    expect(pushes).toEqual([]);
    expect(emails).toEqual([]);
    // and a later run still leaves them alone
    await runChatReminders({ now: new Date(NOW.getTime() + 3_600_000), db: db.client() as never });
    expect(pushes).toEqual([]);
    expect(emails).toEqual([]);
  });

  it("each channel settles on its own: the push reconciled as sent, the email kept as unverified", async () => {
    stuck("push", 20 * 60_000);
    stuck("email", 20 * 60_000);
    log("sent", 1_000, 20 * 60_000);
    await run();
    expect(rowOf("push")).toMatchObject({ status: "sent", reason: "reconciled" });
    expect(rowOf("email")).toMatchObject({ status: "failed", reason: "stale_unverified" });
    expect(pushes).toEqual([]);
    expect(emails).toEqual([]);
  });

  it("a claim younger than the stale threshold is a run still working: untouched, and not sent a second time", async () => {
    stuck("push", STALE_CLAIM_MS - 60_000);
    stuck("email", STALE_CLAIM_MS - 60_000);
    const r = await run();
    expect(r.recovered).toEqual({ reconciled: 0, reopened: 0, retained: 0 });
    expect(rowOf("push").status).toBe("sending");
    expect(pushes).toEqual([]);
    expect(emails).toEqual([]);
  });

  it("evidence from a different send (another chat's tag, or long after the claim) is not this send's", async () => {
    stuck("push", 20 * 60_000);
    db.tables.push_delivery_log!.push({ user_id: R, tag: "chat-reminder:another-chat", status: "sent", created_at: ago(19 * 60_000) });
    db.tables.push_delivery_log!.push({ user_id: R, tag: `chat-reminder:${DM}`, status: "sent", created_at: ago(1 * 60_000) }); // 19 minutes after the claim
    await recoverStaleClaims(db.client() as never, "chat_reminder_48h", NOW);
    expect(rowOf("push")).toMatchObject({ status: "failed", reason: "stale_unverified" });
  });
});

describe("concurrent runs", () => {
  it("🔴 two runs at the same moment on the same due batch: ONE push and ONE email, two ledger rows", async () => {
    await Promise.all([run(), run()]);
    expect(pushes).toHaveLength(1);
    expect(emails).toHaveLength(1);
    expect(db.tables[LEDGER]).toHaveLength(2);
  });

  it("two recoveries at once settle each stuck row exactly once (compare-and-set on the claim time)", async () => {
    stuck("push", 20 * 60_000);
    stuck("email", 20 * 60_000);
    const [a, b] = await Promise.all([recoverStaleClaims(db.client() as never, "chat_reminder_48h", NOW), recoverStaleClaims(db.client() as never, "chat_reminder_48h", NOW)]);
    expect(a.retained + b.retained).toBe(2);
    expect(db.tables[LEDGER]!.every((r) => r.status === "failed" && r.reason === "stale_unverified")).toBe(true);
  });

  it("a row a live run finishes while recovery looks at it is left as the live run recorded it", async () => {
    stuck("push", 20 * 60_000);
    const client = db.client() as { from: (t: string) => unknown };
    let finished = false;
    const wrapped = {
      from: (t: string) => {
        // the moment recovery reads the log, the live run records its outcome (a fresh claim time)
        if (t === "push_delivery_log" && !finished) {
          finished = true;
          Object.assign(rowOf("push"), { status: "sent", reason: null, claimed_at: ago(1_000) });
        }
        return client.from(t);
      },
    };
    const r = await recoverStaleClaims(wrapped as never, "chat_reminder_48h", NOW);
    expect(r).toEqual({ reconciled: 0, reopened: 0, retained: 0 });
    expect(rowOf("push")).toMatchObject({ status: "sent", reason: null });
  });
});
