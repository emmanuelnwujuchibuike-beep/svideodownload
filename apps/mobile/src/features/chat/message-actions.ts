/**
 * What can be done to a chat message, and the optimistic changes the app shows while the server
 * confirms them. Pure (no React, no network) so every rule is unit-tested. The rules are the
 * website's (features/social/conversation-room.tsx): only your own text can be edited or unsent,
 * a deleted message offers nothing but its place in the thread, and one reaction per member.
 */
import type { ChatMessage, ChatPoll } from "@frenzsave/sdk";

export type MessageAction = "reply" | "copy" | "edit" | "pin" | "unpin" | "star" | "unstar" | "forward" | "reactions" | "unsend";

/** The website's edit window is unlimited for your own text; a card (poll, gift, location) or a file can't be edited. */
function isPlainText(m: ChatMessage): boolean {
  return !m.metadata && m.attachments.length === 0 && m.body.trim().length > 0;
}

export function messageActions(m: ChatMessage, opts: { starred: boolean }): MessageAction[] {
  if (m.deletedAt) return [];
  const out: MessageAction[] = ["reply"];
  if (m.body.trim()) out.push("copy");
  if (m.mine && isPlainText(m)) out.push("edit");
  out.push(m.pinned ? "unpin" : "pin");
  out.push(opts.starred ? "unstar" : "star");
  out.push("forward");
  if (m.reactions.length) out.push("reactions");
  if (m.mine) out.push("unsend");
  return out;
}

/** The viewer's current reaction on a message, if any. */
export function myReaction(m: ChatMessage): string | null {
  return m.reactions.find((r) => r.mine)?.emoji ?? null;
}

/**
 * The message with the viewer's reaction set to `emoji` (null removes it). One reaction per member,
 * as on the server: picking a new emoji moves yours, picking the same one again takes it away.
 */
export function withReaction(m: ChatMessage, emoji: string | null): ChatMessage {
  const prev = myReaction(m);
  let reactions = m.reactions
    .map((r) => (r.emoji === prev ? { ...r, count: r.count - 1, mine: false } : r))
    .filter((r) => r.count > 0);
  if (emoji) {
    const hit = reactions.find((r) => r.emoji === emoji);
    reactions = hit ? reactions.map((r) => (r.emoji === emoji ? { ...r, count: r.count + 1, mine: true } : r)) : [...reactions, { emoji, count: 1, mine: true }];
  }
  return { ...m, reactions };
}

/** Tapping an emoji: the same one again removes yours; another one replaces it. */
export function nextReaction(m: ChatMessage, tapped: string): string | null {
  return myReaction(m) === tapped ? null : tapped;
}

/** The one-line quote shown above a reply and in the composer's "Replying to" bar. */
export function quoteText(body: string, deleted: boolean, max = 90): string {
  if (deleted) return "Message deleted";
  const t = body.replace(/\s+/g, " ").trim();
  if (!t) return "Attachment";
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** "Ada is typing…", the website's wording (conversation-room.tsx typingLabel). */
export function typingLabel(names: string[]): string | null {
  if (names.length === 0) return null;
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
  return `${names[0]} and ${names.length - 1} others are typing…`;
}

/** Each option's share of the votes, whole percent, for the poll bars. Zero votes → all zero. */
export function pollShares(p: Pick<ChatPoll, "votesByOption" | "totalVotes">): number[] {
  if (p.totalVotes <= 0) return p.votesByOption.map(() => 0);
  return p.votesByOption.map((v) => Math.round((v / p.totalVotes) * 100));
}

/** The poll after the viewer votes for `index` (a second vote moves it), shown before the server answers. */
export function withVote(p: ChatPoll, index: number): ChatPoll {
  if (index < 0 || index >= p.options.length || p.viewerOptionIndex === index) return p;
  const votes = [...p.votesByOption];
  let total = p.totalVotes;
  if (p.viewerOptionIndex !== null && votes[p.viewerOptionIndex] !== undefined) votes[p.viewerOptionIndex] = Math.max(0, votes[p.viewerOptionIndex]! - 1);
  else total += 1;
  votes[index] = (votes[index] ?? 0) + 1;
  return { ...p, votesByOption: votes, totalVotes: total, viewerOptionIndex: index };
}

/** The poll id a poll message carries (metadata.kind === "poll"), or null. */
export function pollIdOf(m: ChatMessage): string | null {
  const meta = m.metadata as { kind?: string; pollId?: unknown } | null;
  return meta?.kind === "poll" && typeof meta.pollId === "string" ? meta.pollId : null;
}

/** A poll the composer can send: a question and 2–6 non-empty options (the server's and the website's rule). */
export function pollDraftError(question: string, options: string[]): string | null {
  if (!question.trim()) return "Ask a question.";
  const filled = options.map((o) => o.trim()).filter(Boolean);
  if (filled.length < 2) return "Add at least two options.";
  if (filled.length > 6) return "Six options at most.";
  if (question.trim().length > 300 || filled.some((o) => o.length > 100)) return "That's too long.";
  return null;
}

/** Swipe a message right to reply: how far it slides, where a reply fires, and when the swipe (not the list) owns it. */
export const SWIPE_MAX = 72;
export const SWIPE_FIRE = 56;
export function swipeClaims(dx: number, dy: number): boolean {
  return dx > 12 && dx > Math.abs(dy) * 2;
}
/** The bubble's slide for a finger at dx: follows it, then eases off past the end (never left of where it sits). */
export function swipeOffset(dx: number): number {
  if (dx <= 0) return 0;
  return dx <= SWIPE_MAX ? dx : SWIPE_MAX + (dx - SWIPE_MAX) * 0.2;
}
