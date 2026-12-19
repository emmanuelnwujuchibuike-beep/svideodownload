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
 * What a bubble shows: text; photos and videos (tap for full screen); a voice note with its bars; a file card; a
 * place; a friend's card; a gift. Anything else gets a short, truthful label.
 */
export type MediaTile = { kind: "image" | "video"; url: string; thumb: string | null; width: number | null; height: number | null; durationMs: number | null };
export type BubbleContent =
  | { kind: "text"; text: string }
  | { kind: "deleted" }
  | { kind: "media"; items: MediaTile[]; caption: string | null }
  | { kind: "voice"; url: string; durationMs: number | null; waveform: number[] | null; caption: string | null }
  | { kind: "file"; url: string; name: string; sizeBytes: number | null; mime: string | null; caption: string | null }
  | { kind: "location"; lat: number; lng: number; label: string | null }
  | { kind: "contact"; friendId: string; displayName: string; handle: string; avatarUrl: string | null }
  | { kind: "gift"; name: string; imageUrl: string | null; quantity: number; note: string | null }
  | { kind: "label"; icon: "videocam" | "mic" | "document" | "location" | "person" | "stats-chart" | "gift" | "lock-closed"; text: string };

/** A file's name for its card: its own, else the last part of its address. */
export function fileName(name: string | null | undefined, url: string): string {
  if (name?.trim()) return name.trim();
  const last = url.split("?")[0]!.split("/").pop() ?? "";
  return last ? decodeURIComponent(last) : "File";
}

/**
 * A chat notice ("Dan turned on disappearing messages…", "Request accepted…"): metadata { kind: "system", text },
 * an empty body. The website draws it as a centred line, never a bubble; so does the app. Null for any other message.
 */
export function systemText(m: Pick<ChatMessage, "metadata" | "deletedAt">): string | null {
  const meta = m.metadata as { kind?: unknown; text?: unknown } | null;
  if (m.deletedAt || meta?.kind !== "system") return null;
  return typeof meta.text === "string" && meta.text.trim() ? meta.text.trim() : null;
}

/** A message with nothing to show (no text, file, card or notice) — left out instead of drawn as an empty bubble. */
export function isBlankMessage(m: ChatMessage): boolean {
  if (m.deletedAt) return false;
  const meta = m.metadata as { kind?: unknown } | null;
  if (meta?.kind === "system") return systemText(m) === null;
  if (meta?.kind) return false;
  return !m.body.trim() && m.attachments.length === 0;
}

export function bubbleContent(m: ChatMessage): BubbleContent {
  if (m.deletedAt) return { kind: "deleted" };
  const meta = m.metadata as { kind?: string; name?: string; label?: string | null; displayName?: string; handle?: string; friendId?: string; avatarUrl?: string | null; lat?: number; lng?: number; imageUrl?: string | null; quantity?: number; note?: string } | null;
  if (meta?.kind === "sub_post") return { kind: "label", icon: "lock-closed", text: "This message can only be opened on frenzsave.com." };
  if (meta?.kind === "gift")
    return { kind: "gift", name: meta.name || "A gift", imageUrl: meta.imageUrl ?? null, quantity: typeof meta.quantity === "number" && meta.quantity > 1 ? meta.quantity : 1, note: typeof meta.note === "string" && meta.note.trim() ? meta.note : null };
  if (meta?.kind === "gift_thanks") return { kind: "label", icon: "gift", text: `Said thanks for ${meta.name ?? "a gift"}` };
  if (meta?.kind === "location") {
    if (typeof meta.lat === "number" && typeof meta.lng === "number") return { kind: "location", lat: meta.lat, lng: meta.lng, label: meta.label ?? null };
    return { kind: "label", icon: "location", text: meta.label ? `Location: ${meta.label}` : "Shared a location" };
  }
  if (meta?.kind === "contact") {
    if (meta.friendId && meta.handle) return { kind: "contact", friendId: meta.friendId, displayName: meta.displayName || `@${meta.handle}`, handle: meta.handle, avatarUrl: meta.avatarUrl ?? null };
    return { kind: "label", icon: "person", text: `Contact: ${meta.displayName ?? "a friend"}` };
  }
  if (meta?.kind === "poll") return { kind: "label", icon: "stats-chart", text: "Poll — vote on frenzsave.com" };

  const caption = m.body.trim() || null;
  const media = m.attachments.filter((a) => a.kind === "image" || a.kind === "video");
  if (media.length)
    return { kind: "media", items: media.map((a) => ({ kind: a.kind as "image" | "video", url: a.url, thumb: a.thumbnailUrl, width: a.width, height: a.height, durationMs: a.durationMs })), caption };
  const first = m.attachments[0];
  if (first?.kind === "audio") return { kind: "voice", url: first.url, durationMs: first.durationMs, waveform: first.waveform ?? null, caption };
  if (first) return { kind: "file", url: first.url, name: fileName(first.filename, first.url), sizeBytes: first.sizeBytes ?? null, mime: first.mimeType ?? null, caption };
  return { kind: "text", text: m.body };
}

/** Bars for a voice note that came without any (an older note): a gentle even wave, never a made-up shape. */
export function voiceBars(waveform: number[] | null, count: number): number[] {
  if (!waveform?.length) return Array.from({ length: count }, () => 30);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const from = Math.floor((i * waveform.length) / count);
    const to = Math.max(from + 1, Math.floor(((i + 1) * waveform.length) / count));
    out.push(Math.max(...waveform.slice(from, to)));
  }
  return out.map((v) => Math.max(6, Math.min(100, v)));
}

/** Directions to a shared place in the phone's own maps app. */
export function mapsLink(lat: number, lng: number, label: string | null, ios: boolean): string {
  const q = encodeURIComponent(label ?? `${lat},${lng}`);
  return ios ? `http://maps.apple.com/?ll=${lat},${lng}&q=${q}` : `geo:${lat},${lng}?q=${lat},${lng}(${q})`;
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
