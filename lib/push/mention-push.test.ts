import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/*
  Comment @mention pushes (2026-11-03). The REAL sendSmartPush decides — the member's push switches, the social
  category, Do Not Disturb — over an in-memory database; only the device sender at the very end is a recorder,
  and email is a recorder that must never be called (mentions have no email). Nothing leaves the test.

  The rows below stand in for what the notify_on_comment_mention trigger (0232) writes: one `mention` row per
  member it decided may be told, carrying the comment's id. The module pushes exactly those rows.
*/

let db: FakeDb;
const devicePushes: { userId: string; title: string; body: string; url?: string; tag?: string }[] = [];
const emails: string[] = [];

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/push/web-push", () => ({
  sendPushToUser: async (userId: string, p: { title: string; body: string; url?: string; tag?: string }) => {
    devicePushes.push({ userId, title: p.title, body: p.body, url: p.url, tag: p.tag });
    return { devices: 1, accepted: 1 };
  },
}));
vi.mock("@/lib/email/member-email", () => ({ emailMember: async (userId: string) => (emails.push(userId), "sent") }));

const { pushCommentMentions } = await import("./mention-push");

const ACTOR = "a0000000-0000-4000-8000-000000000001";
const B = "b0000000-0000-4000-8000-000000000002";
const C = "c0000000-0000-4000-8000-000000000003";
const POST = "p0000000-0000-4000-8000-000000000004";
const COMMENT = "d0000000-0000-4000-8000-000000000005";

const mentionRow = (userId: string, commentId = COMMENT, actorId = ACTOR) => ({ id: crypto.randomUUID(), user_id: userId, actor_id: actorId, type: "mention", post_id: POST, comment_id: commentId, delivery: null, created_at: new Date().toISOString() });

beforeEach(() => {
  devicePushes.length = 0;
  emails.length = 0;
  db = fakeDb({
    notifications: [],
    profiles: [{ id: ACTOR, display_name: "Ada", handle: "ada" }],
    posts: [{ id: POST, title: "Sunset reel" }],
    notification_settings: [],
    muted_creators: [],
    push_delivery_log: [],
  });
});
const run = () => pushCommentMentions({ actorId: ACTOR, postId: POST, commentId: COMMENT });

describe("comment @mentions push — exactly the members the trigger notified", () => {
  it("one mention: one push, the person as the title, the post as the link", async () => {
    db.tables.notifications!.push(mentionRow(B));
    expect(await run()).toEqual({ pushed: 1, skipped: 0 });
    expect(devicePushes).toEqual([{ userId: B, title: "Ada", body: "Mentioned you in a comment · Sunset reel", url: `/p/${POST}`, tag: `mention:${COMMENT}` }]);
  });

  it("several mentions: one push each", async () => {
    db.tables.notifications!.push(mentionRow(B), mentionRow(C));
    await run();
    expect(devicePushes.map((p) => p.userId).sort()).toEqual([B, C]);
  });

  it("the same member mentioned twice in one comment: one push", async () => {
    db.tables.notifications!.push(mentionRow(B), mentionRow(B));
    await run();
    expect(devicePushes.map((p) => p.userId)).toEqual([B]);
  });

  it("a self-mention never pushes the commenter (the trigger writes no row; a stray one is ignored too)", async () => {
    db.tables.notifications!.push(mentionRow(ACTOR));
    expect(await run()).toEqual({ pushed: 0, skipped: 0 });
    expect(devicePushes).toEqual([]);
  });

  it("a blocked member: the trigger wrote no row, so no push", async () => {
    // (0232 skips a block either way, and the post owner / parent author who get the comment push instead)
    expect(await run()).toEqual({ pushed: 0, skipped: 0 });
    expect(devicePushes).toEqual([]);
  });

  it("a member who muted the commenter is not pushed; an expired temporary mute no longer counts", async () => {
    db.tables.notifications!.push(mentionRow(B), mentionRow(C));
    db.tables.muted_creators!.push({ muter_id: B, muted_id: ACTOR, expires_at: null }, { muter_id: C, muted_id: ACTOR, expires_at: "2020-01-01T00:00:00Z" });
    expect(await run()).toEqual({ pushed: 1, skipped: 1 });
    expect(devicePushes.map((p) => p.userId)).toEqual([C]);
  });

  it("push switched off (master, push, or the social category): nothing reaches the device — the in-app row is kept and stamped", async () => {
    for (const settings of [{ master_enabled: false }, { push_enabled: false }, { category_prefs: { social: { enabled: true, push: false } } }]) {
      devicePushes.length = 0;
      db.tables.notifications = [mentionRow(B)];
      db.tables.notification_settings = [{ user_id: B, master_enabled: true, push_enabled: true, in_app_enabled: true, category_prefs: {}, quiet_hours_enabled: false, quiet_hours_start_utc: 22, quiet_hours_end_utc: 8, hide_push_preview: false, digest_enabled: true, last_digest_sent_at: null, ...settings }];
      await run();
      expect(devicePushes, JSON.stringify(settings)).toEqual([]);
      expect(db.tables.notifications![0]!.delivery, JSON.stringify(settings)).toBe("in_app");
    }
  });

  it("email is never involved — mentions have no email, whatever the push preference", async () => {
    db.tables.notifications!.push(mentionRow(B));
    await run();
    db.tables.notification_settings = [{ user_id: C, master_enabled: true, push_enabled: false, in_app_enabled: true, category_prefs: {}, quiet_hours_enabled: false, quiet_hours_start_utc: 22, quiet_hours_end_utc: 8, hide_push_preview: false, digest_enabled: true, last_digest_sent_at: null }];
    db.tables.notifications = [mentionRow(C)];
    await run();
    expect(emails).toEqual([]);
  });

  it("an ordinary comment (no mention rows) pushes nothing; another comment's mentions are not this comment's", async () => {
    db.tables.notifications!.push(mentionRow(B, "e0000000-0000-4000-8000-000000000009"), { ...mentionRow(C), type: "comment" });
    expect(await run()).toEqual({ pushed: 0, skipped: 0 });
    expect(devicePushes).toEqual([]);
  });

  it("wired: the comments route pushes mentions after the insert, only for a body with an @, without touching comment / reply pushes", () => {
    const src = readFileSync("app/api/posts/[id]/comments/route.ts", "utf8");
    expect(src).toContain('if (body.includes("@")) after(() => pushCommentMentions({ actorId: user.id, postId: id, commentId: data.id as string }));');
    expect(src.indexOf('from("post_comments").insert(insert)')).toBeLessThan(src.indexOf("pushCommentMentions({"));
    expect(src).toContain('after(() => pushSocialEvent({ actorId: user.id, type: "reply", postId: id, recipientId: replyTargetAuthorId }));');
    expect(src).toContain('after(() => pushSocialEvent({ actorId: user.id, type: "comment", postId: id }));');
  });
});
