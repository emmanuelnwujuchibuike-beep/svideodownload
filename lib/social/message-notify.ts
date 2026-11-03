/**
 * Who a new chat message may ALERT — push, email, or a message-request notice (app/api/messages/route.ts).
 *
 * 🔴 FIXED 2026-11-03 (notification audit, owner-approved Phase 2): muting a chat did not stop its pushes or
 * emails. The route picked recipients as "every active member but the sender" and never read
 * `conversation_members.muted` — only the typing push did (lib/social/messages.ts typingPushTarget). The inbox
 * shows a muted chat with a bell-off icon and no unread count, and the push's own "Mute" button sets that flag,
 * so a member who pressed Mute kept getting buzzed by the very chat they had silenced.
 *
 * Mute is per member and applies to every kind of chat — direct, secret and group — exactly as the inbox and
 * the typing push read it. Nothing about a mention overrides it: no mute exception exists anywhere in the app.
 *
 * What mute does NOT do: the message is still stored and delivered into the chat, the unread state and the
 * Realtime update are unchanged, and the in-app notification row (written by lib/social/messages.ts) still
 * exists. Only the interrupting channels — the push, the email, the request notice — leave a muted member out.
 *
 * Blocks: sendMessage already refuses a one-to-one message across a block or a messaging restriction, so no
 * alert can come from one there. In a GROUP the sender and a member may have blocked each other and still share
 * the chat; a member is never alerted about a message from someone either of them blocked or restricted from
 * messaging — the pair rule sendMessage uses (lib/social/messages.ts bothBlocked).
 *
 * Archived and hidden chats keep their existing behaviour: a hidden chat reappears on new activity (0068), and
 * archiving tidies the inbox without silencing it. Only Mute silences.
 *
 * Pure: the route reads the rows, this decides.
 */

export interface MemberRow {
  user_id: string;
  muted?: boolean | null;
}
export interface BlockRow {
  blocker_id: string;
  blocked_id: string;
}
export interface RestrictionRow {
  restrictor_id: string;
  restricted_id: string;
}

export type SkipReason = "muted" | "blocked";

export function messageAlertRecipients(input: {
  senderId: string;
  /** active members of the chat (left_at is null) */
  members: readonly MemberRow[];
  /** the sender's blocks, either direction */
  blocks?: readonly BlockRow[];
  /** the sender's messaging restrictions, either direction */
  restrictions?: readonly RestrictionRow[];
}): { alert: string[]; skipped: { userId: string; reason: SkipReason }[] } {
  const cutOff = new Set<string>();
  for (const b of input.blocks ?? []) {
    if (b.blocker_id === input.senderId) cutOff.add(b.blocked_id);
    if (b.blocked_id === input.senderId) cutOff.add(b.blocker_id);
  }
  for (const r of input.restrictions ?? []) {
    if (r.restrictor_id === input.senderId) cutOff.add(r.restricted_id);
    if (r.restricted_id === input.senderId) cutOff.add(r.restrictor_id);
  }
  const alert: string[] = [];
  const skipped: { userId: string; reason: SkipReason }[] = [];
  const seen = new Set<string>();
  for (const m of input.members) {
    if (m.user_id === input.senderId || seen.has(m.user_id)) continue;
    seen.add(m.user_id);
    if (m.muted === true) skipped.push({ userId: m.user_id, reason: "muted" });
    else if (cutOff.has(m.user_id)) skipped.push({ userId: m.user_id, reason: "blocked" });
    else alert.push(m.user_id);
  }
  return { alert, skipped };
}
