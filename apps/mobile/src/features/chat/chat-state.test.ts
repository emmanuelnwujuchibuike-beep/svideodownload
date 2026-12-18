import type { ChatMessage } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { bubbleContent, conversationTitle, dayLabel, mergeMessages, previewFor, settlePending } from "./chat-state";

function msg(over: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "m1",
    body: "hi",
    createdAt: "2026-12-17T10:00:00.000Z",
    mine: false,
    senderId: "u2",
    encryptionIv: null,
    deliveredAt: null,
    readAt: null,
    replyTo: null,
    editedAt: null,
    deletedAt: null,
    pinned: false,
    reactions: [],
    attachments: [],
    metadata: null,
    ...over,
  };
}

describe("chat state", () => {
  it("merges a delta: edits replace, new messages append in time order", () => {
    const a = [msg({ id: "1", createdAt: "2026-12-17T10:00:00Z" }), msg({ id: "2", createdAt: "2026-12-17T10:01:00Z" })];
    const merged = mergeMessages(a, [msg({ id: "2", body: "edited", createdAt: "2026-12-17T10:01:00Z" }), msg({ id: "3", createdAt: "2026-12-17T10:02:00Z" })]);
    expect(merged.map((m) => [m.id, m.body])).toEqual([
      ["1", "hi"],
      ["2", "edited"],
      ["3", "hi"],
    ]);
  });

  it("settles a pending bubble once the thread has the message the server created, keeps the rest", () => {
    const pending = [
      { clientId: "a", body: "hello", createdAt: "2026-12-17T10:00:00.000Z", state: "sent" as const, serverId: "9" },
      { clientId: "b", body: "hello", createdAt: "2026-12-17T10:00:00.000Z", state: "sending" as const },
      { clientId: "c", body: "lost", createdAt: "2026-12-17T10:00:00.000Z", state: "failed" as const },
    ];
    const left = settlePending(pending, [msg({ id: "9", body: "hello", mine: true })]);
    expect(left.map((p) => p.clientId)).toEqual(["b", "c"]);
  });

  it("names conversations and previews honestly", () => {
    const other = { id: "u", handle: "ada", displayName: "Ada", avatarUrl: null, isVerified: false };
    expect(conversationTitle({ type: "direct", title: null, other })).toBe("Ada");
    expect(conversationTitle({ type: "group", title: null, other: null })).toBe("Group chat");
    expect(previewFor({ type: "direct", lastBody: null, lastMessageKind: "image", fromMe: true })).toBe("You: Photo");
    expect(previewFor({ type: "secret", lastBody: "ciphertext", lastMessageKind: null, fromMe: false })).toBe("Secret chat");
  });

  it("never shows Exclusive content in the app", () => {
    expect(bubbleContent(msg({ metadata: { kind: "sub_post", postId: "x" } }))).toMatchObject({ kind: "label", icon: "lock-closed" });
  });

  it("shows deleted messages as deleted and photos as photos", () => {
    expect(bubbleContent(msg({ deletedAt: "2026-12-17T10:00:00Z" }))).toEqual({ kind: "deleted" });
    const photo = msg({ body: "", attachments: [{ id: "a", kind: "image", url: "https://m/1.jpg", thumbnailUrl: null, width: null, height: null, durationMs: null }] });
    expect(bubbleContent(photo)).toEqual({ kind: "images", urls: ["https://m/1.jpg"], caption: null });
  });

  it("labels days", () => {
    const now = new Date("2026-12-17T18:00:00");
    expect(dayLabel("2026-12-17T09:00:00", now)).toBe("Today");
    expect(dayLabel("2026-12-16T09:00:00", now)).toBe("Yesterday");
    expect(dayLabel("2026-11-02T09:00:00", now)).toBe("2 Nov");
  });
});

describe("gift bubbles", () => {
  const base = { id: "m", body: "", mine: false, deletedAt: null, attachments: [] } as unknown as Parameters<typeof bubbleContent>[0];
  it("show the sticker, how many and the note from the gift message's metadata", () => {
    expect(bubbleContent({ ...base, metadata: { kind: "gift", name: "Rose", imageUrl: "https://x/r.png", quantity: 3, note: "for you" } })).toEqual({ kind: "gift", name: "Rose", imageUrl: "https://x/r.png", quantity: 3, note: "for you" });
    expect(bubbleContent({ ...base, metadata: { kind: "gift", name: "Rose" } })).toEqual({ kind: "gift", name: "Rose", imageUrl: null, quantity: 1, note: null });
  });
  it("read the fields the server writes on a gift message", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(__dirname, "../../../../../lib/gift/gifts-server.ts"), "utf8");
    const block = /kind: "gift",([\s\S]*?)\n\s*\},/.exec(src)?.[1] ?? "";
    for (const k of ["name", "imageUrl", "quantity", "note"]) expect(block).toContain(k);
  });
});
