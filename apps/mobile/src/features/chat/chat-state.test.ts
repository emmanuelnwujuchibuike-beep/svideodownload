import type { ChatMessage } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { bubbleContent, conversationTitle, isBlankMessage, systemText, dayLabel, mergeMessages, previewFor, settlePending } from "./chat-state";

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
    expect(bubbleContent(photo)).toEqual({ kind: "media", items: [{ kind: "image", url: "https://m/1.jpg", thumb: null, width: null, height: null, durationMs: null }], caption: null });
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

describe("rich bubbles (what the website's chat room draws)", () => {
  const att = (over: Record<string, unknown>) => ({ id: "a", kind: "image", url: "https://m/x", thumbnailUrl: null, width: null, height: null, durationMs: null, ...over }) as ChatMessage["attachments"][number];
  it("photos and videos together are one grid, with the caption", () => {
    const c = bubbleContent(msg({ body: "look", attachments: [att({}), att({ kind: "video", url: "https://m/v.mp4", thumbnailUrl: "https://m/v.jpg", durationMs: 4000 })] }));
    expect(c).toMatchObject({ kind: "media", caption: "look" });
    expect(c.kind === "media" && c.items.map((i) => i.kind)).toEqual(["image", "video"]);
  });
  it("a voice note plays with its own bars; an older one without bars gets an even wave, not a made-up shape", async () => {
    const { voiceBars } = await import("./chat-state");
    expect(bubbleContent(msg({ body: "", attachments: [att({ kind: "audio", url: "https://m/a.m4a", durationMs: 3000, waveform: [10, 90] })] }))).toEqual({ kind: "voice", url: "https://m/a.m4a", durationMs: 3000, waveform: [10, 90], caption: null });
    expect(new Set(voiceBars(null, 8))).toEqual(new Set([30]));
    expect(voiceBars([10, 90, 50, 20], 2)).toEqual([90, 50]);
  });
  it("a file (stored as \"document\") shows its name and size", () => {
    expect(bubbleContent(msg({ body: "", attachments: [att({ kind: "document", url: "https://m/k/Plan%20v2.pdf", filename: null, sizeBytes: 2048, mimeType: "application/pdf" })] }))).toEqual({ kind: "file", url: "https://m/k/Plan%20v2.pdf", name: "Plan v2.pdf", sizeBytes: 2048, mime: "application/pdf", caption: null });
  });
  it("a place and a friend become cards; incomplete ones stay labels", async () => {
    const { mapsLink } = await import("./chat-state");
    expect(bubbleContent(msg({ metadata: { kind: "location", lat: 6.5, lng: 3.4, label: "Lekki" } }))).toEqual({ kind: "location", lat: 6.5, lng: 3.4, label: "Lekki" });
    expect(bubbleContent(msg({ metadata: { kind: "location", label: "Lekki" } }))).toMatchObject({ kind: "label" });
    expect(bubbleContent(msg({ metadata: { kind: "contact", friendId: "f", displayName: "Ada", handle: "ada", avatarUrl: null } }))).toEqual({ kind: "contact", friendId: "f", displayName: "Ada", handle: "ada", avatarUrl: null });
    expect(mapsLink(6.5, 3.4, "Lekki", true)).toBe("http://maps.apple.com/?ll=6.5,3.4&q=Lekki");
    expect(mapsLink(6.5, 3.4, null, false)).toBe("geo:6.5,3.4?q=6.5,3.4(6.5%2C3.4)");
  });
  it("the chat screen draws every rich kind (teeth: a kind with no branch would fall back to nothing)", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const chat = readFileSync(resolve(__dirname, "../../app/chat/[id].tsx"), "utf8");
    for (const k of ["media", "voice", "file", "location", "contact", "gift", "label", "deleted"]) expect(chat).toContain(`content.kind === "${k}"`);
  });
});

describe("chat notices (the empty purple bubbles, owner screenshot 2026-12-19)", () => {
  const notice = msg({ body: "", metadata: { kind: "system", text: "Dan turned on disappearing messages." } });
  it("a system notice is a line of text, never a bubble", () => {
    expect(systemText(notice)).toBe("Dan turned on disappearing messages.");
    expect(isBlankMessage(notice)).toBe(false);
    expect(systemText(msg({ body: "hi" }))).toBeNull();
  });
  it("a message with nothing in it is left out, not drawn empty", () => {
    expect(isBlankMessage(msg({ body: "  ", attachments: [], metadata: null }))).toBe(true);
    expect(isBlankMessage(msg({ body: "", metadata: { kind: "system" } }))).toBe(true);
    expect(isBlankMessage(msg({ body: "hi" }))).toBe(false);
    expect(isBlankMessage(msg({ body: "", metadata: { kind: "gift", name: "Rose" } }))).toBe(false);
  });
  it("the chat screen draws notices as their own row (teeth: fails if they go back into Bubble)", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(__dirname, "../../app/chat/[id].tsx"), "utf8");
    expect(src).toMatch(/const notice = systemText\(m\);\s*if \(notice\) \{\s*rows\.push\(\{ key: m\.id, kind: "system"/);
    expect(src).toMatch(/all\.filter\(\(m\) => !isBlankMessage\(m\)\)/);
    expect(src).toMatch(/if \(item\.kind === "system"\)/);
  });
});
