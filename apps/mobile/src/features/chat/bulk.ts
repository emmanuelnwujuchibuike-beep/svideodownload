/**
 * Several chats at once (owner 2026-12-19: "make users can make different chats from tap and hold and so they can
 * send multiple messages to them, create group, and send announcement"). A long-press on Messages starts picking;
 * what can be done with the picked chats is decided here, so the screen and the tests agree.
 *
 * Nothing new on the server: a message to each chat is POST /api/messages per chat, a group is POST
 * /api/conversations, and an announcement is a group only you can post in (only_admins_can_send, migration 0050)
 * opened with your first message.
 */
import type { ChatConversation } from "@frenzsave/sdk";

/** At most this many chats in one go: messages are sent one by one, inside the server's 30-a-minute limit. */
export const BULK_MAX = 20;
/** The server's own limits (app/api/messages, app/api/conversations). */
export const BODY_MAX = 2800;
export const GROUP_TITLE_MAX = 80;
export const GROUP_MEMBERS_MAX = 49;

export type BulkMode = "message" | "group" | "announcement";

export interface BulkPlan {
  /** Chats a message can go to: not Secret Chats (those are end-to-end encrypted, one by one, behind Face ID). */
  sendTo: Pick<ChatConversation, "id" | "type">[];
  /** People for a new group or announcement: the other person in each picked one-to-one chat, once each. */
  people: string[];
  /** Picked chats left out of a message (Secret Chats). */
  skippedSecret: number;
  /** Picked group chats left out of a new group (their members aren't added for you). */
  skippedGroups: number;
}

export function bulkPlan(picked: Pick<ChatConversation, "id" | "type" | "other">[]): BulkPlan {
  const people: string[] = [];
  for (const c of picked) {
    if (c.type !== "group" && c.other?.id && !people.includes(c.other.id)) people.push(c.other.id);
  }
  return {
    sendTo: picked.filter((c) => c.type !== "secret").map((c) => ({ id: c.id, type: c.type })),
    people: people.slice(0, GROUP_MEMBERS_MAX),
    skippedSecret: picked.filter((c) => c.type === "secret").length,
    skippedGroups: picked.filter((c) => c.type === "group").length,
  };
}

/** Toggle one chat in the picked list; never more than BULK_MAX. */
export function togglePick(ids: string[], id: string): string[] {
  if (ids.includes(id)) return ids.filter((x) => x !== id);
  return ids.length >= BULK_MAX ? ids : [...ids, id];
}

/** Whether a mode can run with these picks and words. */
export function canRun(mode: BulkMode, plan: BulkPlan, body: string, title: string): boolean {
  const words = body.trim().length > 0 && body.length <= BODY_MAX;
  const named = title.trim().length > 0 && title.trim().length <= GROUP_TITLE_MAX;
  if (mode === "message") return plan.sendTo.length > 0 && words;
  if (mode === "group") return plan.people.length > 0 && named;
  return plan.people.length > 0 && named && words;
}

export interface SendOutcome {
  sent: number;
  failed: string[];
}

/**
 * The same words to each chat, one after another. Each chat gets its own client id, kept across a retry of the same
 * send, so tapping Send again after a dropped connection never posts twice where it already landed.
 */
export async function sendToEach(chatIds: string[], body: string, clientIdFor: (chatId: string) => string, send: (chatId: string, body: string, clientId: string) => Promise<unknown>): Promise<SendOutcome> {
  const failed: string[] = [];
  let sent = 0;
  for (const id of chatIds) {
    try {
      await send(id, body, clientIdFor(id));
      sent++;
    } catch {
      failed.push(id);
    }
  }
  return { sent, failed };
}

/** The line shown when a send ends. */
export function outcomeLine(o: SendOutcome, skippedSecret: number): string {
  const parts = [o.sent === 1 ? "Sent to 1 chat" : `Sent to ${o.sent} chats`];
  if (o.failed.length) parts.push(`${o.failed.length} didn't send — tap Send to try those again`);
  if (skippedSecret) parts.push(`${skippedSecret} secret ${skippedSecret === 1 ? "chat was" : "chats were"} left out`);
  return parts.join(" · ");
}
