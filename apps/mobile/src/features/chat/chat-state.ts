/**
 * Chat's pure logic (no React): merging a thread with a delta sync, optimistic
 * sends, and the plain words a row or bubble shows for messages the app can't
 * render natively. Kept honest: a message the app can't show says so — it is
 * never hidden or replaced with something it isn't.
 */
import type { ChatConversation, ChatMessage, ChatShareMeta } from "@frenzsave/sdk";

import type { LocalAttachment } from "./send-files";

/** A message shown before the server confirms it. */
export interface PendingMessage {
  clientId: string;
  body: string;
  createdAt: string;
  state: "sending" | "sent" | "failed";
  /** The message id the server returned for this send. */
  serverId?: string;
  /** The message this one answers, shown as a quote on the pending bubble. */
  replyTo?: { id: string; body: string; senderId: string; deleted: boolean } | null;
  /** Files going with it; each is uploaded before the message is sent. */
  files?: LocalAttachment[];
  /** How far the uploads are, 0–1. */
  progress?: number;
  /** A shared place or friend. */
  meta?: ChatShareMeta;
}

/** Merge a delta (`?since=`) into the thread: edits replace by id, new ones append, oldest first. */
export function mergeMessages(existing: ChatMessage[], delta: ChatMessage[]): ChatMessage[] {
  const byId = new Map(existing.map((m) => [m.id, m]));
  for (const m of delta) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));
}

/** Drop pending bubbles once the thread holds the message the server created for them (matched by id, never by text or clock). */
export function settlePending(pending: PendingMessage[], confirmed: ChatMessage[]): PendingMessage[] {
  const ids = new Set(confirmed.map((m) => m.id));
  return pending.filter((p) => !(p.serverId && ids.has(p.serverId)));
}

export function newClientId(now: number = Date.now(), rand: () => number = Math.random): string {
  return `app-${now.toString(36)}-${Math.floor(rand() * 1e9).toString(36)}`;
}

/** The conversation's display name and picture. */
export function conversationTitle(c: Pick<ChatConversation, "type" | "title" | "other">): string {
  if (c.type !== "group" && c.other) return c.other.displayName || `@${c.other.handle}`;
  return c.title ?? "Group chat";
}

export const SECRET_NOTE = "Secret chats are end-to-end encrypted and open on frenzsave.com for now.";

/** The inbox row's preview line. */
export function previewFor(c: Pick<ChatConversation, "type" | "lastBody" | "lastMessageKind" | "fromMe">): string {
  if (c.type === "secret") return "Secret chat";
  const kindLabel: Record<NonNullable<ChatConversation["lastMessageKind"]>, string> = {
    image: "Photo",
    video: "Video",
    audio: "Voice message",
    file: "File",
    location: "Location",
    contact: "Contact",
    poll: "Poll",
  };
  const text = c.lastBody?.trim() ? c.lastBody.trim() : c.lastMessageKind ? kindLabel[c.lastMessageKind] : "Say hello";
  return c.fromMe ? `You: ${text}` : text;
}

/**
 * What a bubble shows. Text messages show their text; the rest get a short,
 * truthful label (the website renders richer cards for these).
 */
export type BubbleContent =
  | { kind: "text"; text: string }
  | { kind: "deleted" }
  | { kind: "images"; urls: string[]; caption: string | null }
  | { kind: "gift"; name: string; imageUrl: string | null; quantity: number; note: string | null }
  | { kind: "label"; icon: "videocam" | "mic" | "document" | "location" | "person" | "stats-chart" | "gift" | "lock-closed"; text: string };

export function bubbleContent(m: ChatMessage): BubbleContent {
  if (m.deletedAt) return { kind: "deleted" };
  const meta = m.metadata as { kind?: string; name?: string; label?: string | null; displayName?: string; imageUrl?: string | null; quantity?: number; note?: string } | null;
  if (meta?.kind === "sub_post") return { kind: "label", icon: "lock-closed", text: "This message can only be opened on frenzsave.com." };
  if (meta?.kind === "gift")
    return { kind: "gift", name: meta.name || "A gift", imageUrl: meta.imageUrl ?? null, quantity: typeof meta.quantity === "number" && meta.quantity > 1 ? meta.quantity : 1, note: typeof meta.note === "string" && meta.note.trim() ? meta.note : null };
  if (meta?.kind === "gift_thanks") return { kind: "label", icon: "gift", text: `Said thanks for ${meta.name ?? "a gift"}` };
  if (meta?.kind === "location") return { kind: "label", icon: "location", text: meta.label ? `Location: ${meta.label}` : "Shared a location" };
  if (meta?.kind === "contact") return { kind: "label", icon: "person", text: `Contact: ${meta.displayName ?? "a friend"}` };
  if (meta?.kind === "poll") return { kind: "label", icon: "stats-chart", text: "Poll — vote on frenzsave.com" };

  const images = m.attachments.filter((a) => a.kind === "image").map((a) => a.url);
  if (images.length) return { kind: "images", urls: images, caption: m.body.trim() || null };
  const first = m.attachments[0];
  if (first) {
    const label = first.kind === "video" ? "Video" : first.kind === "audio" ? "Voice message" : "File";
    const icon = first.kind === "video" ? "videocam" : first.kind === "audio" ? "mic" : "document";
    return { kind: "label", icon, text: m.body.trim() ? `${label} · ${m.body.trim()}` : label };
  }
  return { kind: "text", text: m.body };
}

/** "Today", "Yesterday" or a date, for the day pill between message groups. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const t = new Date(iso);
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(now) - start(t)) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${t.getDate()} ${months[t.getMonth()]}${t.getFullYear() === now.getFullYear() ? "" : ` ${t.getFullYear()}`}`;
}
