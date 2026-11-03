import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/*
  Phase 3 mute-consistency audit (2026-11-03). Phase 2 made a muted chat stop pushing and emailing NEW MESSAGES
  (app/api/messages/route.ts). Two more chat pushes ignored mute:
    · a REACTION to a message pushed its author even when they had muted the chat (or left the group, or were
      across a block with the reactor in a group);
    · a STORY REPLY — which arrives as a direct message — pushed the story's author even when they had muted that
      direct chat.
  Both now ask the same helper the message route uses (lib/social/message-notify.ts). The reaction is still saved
  and the reply is still delivered; only the push is left out. Real route handlers, in-memory database, push is a
  recorder — nothing leaves the test.
*/

let db: FakeDb;
const pending: (() => unknown)[] = [];
const pushes: { userId: string; title: string }[] = [];

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void pending.push(fn) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => Object.assign(db.client() as object, { auth: { getUser: async () => ({ data: { user: { id: ACTOR } } }) } }),
}));
vi.mock("@/lib/notifications/smart-delivery", () => ({
  sendSmartPush: async (userId: string, p: { title: string }) => {
    pushes.push({ userId, title: p.title });
    return { decision: "push", reasons: [], devices: 1, accepted: 1 };
  },
}));
vi.mock("@/lib/social/messages", async (orig) => ({
  ...(await orig<typeof import("@/lib/social/messages")>()),
  getOrCreateConversation: async () => ({ ok: true, id: CONV }),
  sendMessage: async () => ({ ok: true, id: "m-reply" }),
}));

const ACTOR = "a0000000-0000-4000-8000-000000000001"; // reacts / replies
const AUTHOR = "b0000000-0000-4000-8000-000000000002"; // wrote the message / the story
const CONV = "c0000000-0000-4000-8000-000000000003";
const MSG = "d0000000-0000-4000-8000-000000000004";

function world(opts: { type?: "direct" | "group"; muted?: boolean; left?: boolean; blocks?: Record<string, unknown>[]; restrictions?: Record<string, unknown>[] } = {}) {
  db = fakeDb({
    conversations: [{ id: CONV, type: opts.type ?? "direct" }],
    conversation_members: [
      { conversation_id: CONV, user_id: AUTHOR, muted: opts.muted ?? false, left_at: opts.left ? "2026-11-01T00:00:00Z" : null },
      { conversation_id: CONV, user_id: ACTOR, muted: false, left_at: null },
    ],
    messages: [{ id: MSG, conversation_id: CONV, sender_id: AUTHOR, deleted_at: null }],
    message_reactions: [],
    profiles: [{ id: ACTOR, display_name: "Ada", handle: "ada" }],
    blocks: opts.blocks ?? [],
    user_restrictions: opts.restrictions ?? [],
  });
}
async function drain() {
  for (const fn of pending.splice(0)) await fn();
}
async function react() {
  const { POST } = await import("@/app/api/messages/msg/[id]/reactions/route");
  const res = await POST(new Request(`http://x/api/messages/msg/${MSG}/reactions`, { method: "POST", body: JSON.stringify({ emoji: "❤️" }) }), { params: Promise.resolve({ id: MSG }) });
  await drain();
  return res;
}
async function replyToStory() {
  const { POST } = await import("@/app/api/stories/reply/route");
  const res = await POST(new Request("http://x/api/stories/reply", { method: "POST", body: JSON.stringify({ toUserId: AUTHOR, text: "love this" }) }));
  await drain();
  return res;
}

beforeEach(() => {
  pushes.length = 0;
  pending.length = 0;
});

describe("message reactions respect the author's mute", () => {
  it("unmuted: the reaction is saved and its author is pushed (unchanged)", async () => {
    world();
    expect((await react()).status).toBe(200);
    expect(db.tables.message_reactions).toHaveLength(1);
    expect(pushes.map((p) => p.userId)).toEqual([AUTHOR]);
  });

  it("🔴 the author muted the chat: the reaction is saved, but no push", async () => {
    world({ muted: true });
    expect((await react()).status).toBe(200);
    expect(db.tables.message_reactions).toHaveLength(1);
    expect(pushes).toEqual([]);
  });

  it("the author left the group: no push", async () => {
    world({ type: "group", left: true });
    await react();
    expect(pushes).toEqual([]);
  });

  it("a block or messaging restriction between them (a group they share): no push", async () => {
    world({ type: "group", blocks: [{ blocker_id: AUTHOR, blocked_id: ACTOR }] });
    await react();
    expect(pushes).toEqual([]);
    world({ type: "group", restrictions: [{ restrictor_id: ACTOR, restricted_id: AUTHOR, scope: "messaging" }] });
    await react();
    expect(pushes).toEqual([]);
  });
});

describe("story replies respect the author's mute of that chat", () => {
  it("unmuted: the reply is delivered and its author is pushed (unchanged)", async () => {
    world();
    expect((await replyToStory()).status).toBe(200);
    expect(pushes.map((p) => [p.userId, p.title])).toEqual([[AUTHOR, "Ada replied to your story"]]);
  });

  it("🔴 the author muted the chat: the reply is still delivered (200), but no push", async () => {
    world({ muted: true });
    const res = await replyToStory();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, conversationId: CONV });
    expect(pushes).toEqual([]);
  });

  it("a block: the conversation is refused before anything is sent (unchanged — canMessage)", async () => {
    world();
    const messages = await import("@/lib/social/messages");
    const spy = vi.spyOn(messages, "getOrCreateConversation").mockResolvedValueOnce({ ok: false } as never);
    expect((await replyToStory()).status).toBe(403);
    expect(pushes).toEqual([]);
    spy.mockRestore();
  });
});
