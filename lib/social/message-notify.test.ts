import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

import { messageAlertRecipients } from "./message-notify";

/*
  The muted-chat fix (2026-11-03). A muted chat still pushed and emailed: the route never read
  conversation_members.muted. Pinned twice — the pure rule, and the REAL POST /api/messages handler with an
  in-memory database, where push, email and request notices are recorders (nothing leaves the test).
*/

describe("who a message may alert (pure)", () => {
  const S = "sender";

  it("every active member but the sender, once each", () => {
    expect(messageAlertRecipients({ senderId: S, members: [{ user_id: "a" }, { user_id: S }, { user_id: "b", muted: false }, { user_id: "a" }] }).alert).toEqual(["a", "b"]);
  });

  it("a member who muted the chat is left out — and says why", () => {
    const r = messageAlertRecipients({ senderId: S, members: [{ user_id: "a", muted: true }, { user_id: "b", muted: null }] });
    expect(r.alert).toEqual(["b"]);
    expect(r.skipped).toEqual([{ userId: "a", reason: "muted" }]);
  });

  it("a block or messaging restriction either way with the sender leaves the member out", () => {
    const r = messageAlertRecipients({
      senderId: S,
      members: [{ user_id: "a" }, { user_id: "b" }, { user_id: "c" }, { user_id: "d" }, { user_id: "e" }],
      blocks: [{ blocker_id: "a", blocked_id: S }, { blocker_id: S, blocked_id: "b" }, { blocker_id: "x", blocked_id: "e" }],
      restrictions: [{ restrictor_id: "c", restricted_id: S }],
    });
    expect(r.alert).toEqual(["d", "e"]); // e's block is with someone else
    expect(r.skipped.map((s) => s.reason)).toEqual(["blocked", "blocked", "blocked"]);
  });

  it("teeth: ignoring the flag would alert the muted member", () => {
    const members = [{ user_id: "a", muted: true }];
    const naive = members.map((m) => m.user_id);
    expect(naive).not.toEqual(messageAlertRecipients({ senderId: S, members }).alert);
  });
});

/* ── the real route ──────────────────────────────────────────────────────── */

let db: FakeDb;
const pending: (() => unknown)[] = [];
const pushes: { userId: string; title: string }[] = [];
const emails: { recipientIds: string[] }[] = [];
const requests: string[] = [];
const sendResult = vi.hoisted(() => ({ value: { ok: true, id: "m1" } as { ok: boolean; id?: string; reason?: string; duplicate?: boolean } }));

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void pending.push(fn) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "S" } } }) } }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/rate-limit", () => ({ messageLimiter: { limit: async () => ({ success: true }) } }));
vi.mock("@/lib/social/friends", () => ({ listIncomingFriendRequests: async () => [] }));
vi.mock("@/lib/notifications/smart-delivery", () => ({
  sendSmartPush: async (userId: string, payload: { title: string }) => {
    pushes.push({ userId, title: payload.title });
    return { decision: "push", reasons: [], devices: 1, accepted: 1 };
  },
}));
vi.mock("@/lib/social/message-email", () => ({ emailNewMessage: async (i: { recipientIds: string[] }) => void emails.push({ recipientIds: [...i.recipientIds] }) }));
vi.mock("@/lib/social/message-request", () => ({
  isMessageRequest: async () => false,
  notifyMessageRequest: async (_db: unknown, i: { recipientId: string }) => void requests.push(i.recipientId),
}));
vi.mock("@/lib/social/messages", async (orig) => ({
  ...(await orig<typeof import("@/lib/social/messages")>()),
  sendMessage: async () => sendResult.value,
}));

const CONV = "10000000-0000-4000-8000-000000000001";
async function send(body = "hello") {
  const { POST } = await import("@/app/api/messages/route");
  const res = await POST(new Request("http://x/api/messages", { method: "POST", body: JSON.stringify({ conversationId: CONV, body }) }));
  for (const fn of pending.splice(0)) await fn();
  return res;
}
function chat(type: "direct" | "secret" | "group", members: { user_id: string; muted?: boolean }[], extra: Partial<Record<string, Record<string, unknown>[]>> = {}) {
  db = fakeDb({
    conversations: [{ id: CONV, type }],
    conversation_members: [{ conversation_id: CONV, user_id: "S", muted: false, left_at: null }, ...members.map((m) => ({ conversation_id: CONV, left_at: null, muted: false, ...m }))],
    profiles: [{ id: "S", display_name: "Sam", handle: "sam" }, { id: "B", handle: "bea" }, { id: "C", handle: "cal" }, { id: "D", handle: "dee" }],
    messages: [],
    blocks: [],
    user_restrictions: [],
    ...extra,
  });
}

describe("POST /api/messages — mute silences the push and the email, never the message", () => {
  beforeEach(() => {
    pushes.length = 0;
    emails.length = 0;
    requests.length = 0;
    pending.length = 0;
    sendResult.value = { ok: true, id: "m1" };
  });

  it("an unmuted direct chat: push and email, as before", async () => {
    chat("direct", [{ user_id: "B" }]);
    const res = await send();
    expect(res.status).toBe(200);
    expect(pushes.map((p) => p.userId)).toEqual(["B"]);
    expect(emails).toEqual([{ recipientIds: ["B"] }]);
  });

  it("🔴 a muted direct chat: the message is stored and the sender gets ok — but no push, no email", async () => {
    chat("direct", [{ user_id: "B", muted: true }]);
    const res = await send();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, id: "m1" });
    expect(pushes).toEqual([]);
    expect(emails).toEqual([]);
    expect(requests).toEqual([]);
  });

  it("🔴 a muted secret chat: the same", async () => {
    chat("secret", [{ user_id: "B", muted: true }]);
    expect((await send()).status).toBe(200);
    expect(pushes).toEqual([]);
    expect(emails).toEqual([]);
  });

  it("a group: the member who muted it hears nothing — even when @mentioned — the others hear as before", async () => {
    chat("group", [{ user_id: "B", muted: true }, { user_id: "C" }, { user_id: "D" }]);
    await send("hey @bea and @dee");
    expect(pushes.map((p) => p.userId).sort()).toEqual(["C", "D"]);
    expect(pushes.find((p) => p.userId === "D")!.title).toBe("Sam mentioned you");
    expect(emails).toEqual([{ recipientIds: ["C", "D"] }]);
  });

  it("a group member who blocked the sender (or is restricted from them) is not alerted", async () => {
    chat("group", [{ user_id: "B" }, { user_id: "C" }, { user_id: "D" }], {
      blocks: [{ blocker_id: "B", blocked_id: "S" }],
      user_restrictions: [{ restrictor_id: "S", restricted_id: "C", scope: "messaging" }],
    });
    await send();
    expect(pushes.map((p) => p.userId)).toEqual(["D"]);
  });

  it("a blocked one-to-one recipient: sendMessage refuses, so nothing is stored and nothing alerts (unchanged)", async () => {
    chat("direct", [{ user_id: "B" }]);
    sendResult.value = { ok: false, reason: "blocked" };
    const res = await send();
    expect(res.status).toBe(400);
    expect(pending).toEqual([]);
    expect(pushes).toEqual([]);
  });

  it("an offline-queue replay (duplicate) never alerts twice (unchanged)", async () => {
    chat("direct", [{ user_id: "B" }]);
    sendResult.value = { ok: true, id: "m1", duplicate: true };
    await send();
    expect(pushes).toEqual([]);
  });
});
