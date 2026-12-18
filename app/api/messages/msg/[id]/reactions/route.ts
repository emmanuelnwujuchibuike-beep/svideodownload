import { after, NextResponse } from "next/server";
import { z } from "zod";

import { sendSmartPush } from "@/lib/notifications/smart-delivery";
import { flagsOf, isAccountVisibleTo, relationTo } from "@/lib/social/account-visibility";
import { friendIdSet } from "@/lib/social/friend-ids";
import { isMessageReaction } from "@/lib/social/message-meta";
import { type BlockRow, type MemberRow, messageAlertRecipients, type RestrictionRow } from "@/lib/social/message-notify";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const schema = z.object({ emoji: z.string().max(8).optional() });

/**
 * POST /api/messages/msg/[id]/reactions — react to a message. Body may carry
 * an `emoji` (defaults to ❤️); one reaction per user (re-reacting with a
 * different emoji replaces it, mirroring comment_reactions' upsert). Writes
 * go through the RLS-scoped client (not admin) — `message_reactions`' own
 * policy re-verifies the sender is an active member of the message's
 * conversation, matching the comment-reaction precedent this mirrors.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Bad id." }, { status: 400 });

  // Website cookie or the native app's Bearer token; either way the client acts as the member (RLS applies).
  const { supabase, user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  let emoji = "❤️";
  try {
    const parsed = schema.safeParse(await request.json());
    if (parsed.success && parsed.data.emoji && isMessageReaction(parsed.data.emoji)) emoji = parsed.data.emoji;
  } catch {
    /* empty body → default ❤️ */
  }

  const { data: msg } = await supabase
    .from("messages")
    .select("conversation_id, sender_id, deleted_at")
    .eq("id", id)
    .maybeSingle();
  if (!msg) return NextResponse.json({ error: "Message not found." }, { status: 404 });
  // deleteMessage() clears reactions ONCE at delete-time — without this
  // check, a react posted any time after that (the client never showed the
  // pill again, but the endpoint itself didn't care) would permanently
  // reattach a reaction to content that's supposed to be gone for good.
  if (msg.deleted_at) return NextResponse.json({ error: "Message not found." }, { status: 404 });

  const { error } = await supabase
    .from("message_reactions")
    .upsert(
      { message_id: id, conversation_id: msg.conversation_id, user_id: user.id, emoji },
      { onConflict: "message_id,user_id" },
    );
  if (error) return NextResponse.json({ error: "Couldn't react." }, { status: 500 });

  // Device push to the message's author (owner bug 2026-07-12: "message
  // reaction doesn't even send push notification") — the in-app notification
  // row comes from the DB trigger (migration 0042's notify_on_message_
  // reaction), but nothing ever mirrored it to Web Push the way every other
  // social event does. after(), not bare void — see [[vercel-after-fire-and-
  // forget]]; smart delivery so the recipient's settings/quiet-hours apply.
  if (msg.sender_id !== user.id) {
    const senderId = msg.sender_id as string;
    const conversationId = msg.conversation_id as string;
    const reactedEmoji = emoji;
    after(async () => {
      try {
        const db = createAdminClient();
        const [{ data: actor }, { data: authorRow }, { data: blockRows }, { data: restrictionRows }] = await Promise.all([
          db.from("profiles").select("display_name, handle, avatar_url").eq("id", user.id).maybeSingle(),
          // Phase 3 (2026-11-03): the SAME rule as a new message (lib/social/message-notify.ts) — no push to an author
          // who muted the chat, has left it, or is across a block / messaging restriction with the reactor
          db.from("conversation_members").select("user_id, muted").eq("conversation_id", conversationId).eq("user_id", senderId).is("left_at", null),
          db.from("blocks").select("blocker_id, blocked_id").or(`blocker_id.eq.${user.id},blocked_id.eq.${user.id}`),
          db.from("user_restrictions").select("restrictor_id, restricted_id").eq("scope", "messaging").or(`restrictor_id.eq.${user.id},restricted_id.eq.${user.id}`),
        ]);
        const alerted = messageAlertRecipients({ senderId: user.id, members: (authorRow ?? []) as MemberRow[], blocks: (blockRows ?? []) as BlockRow[], restrictions: (restrictionRows ?? []) as RestrictionRow[] }).alert;
        if (!alerted.includes(senderId)) return; // the reaction is saved and its in-app row exists — only the push is left out
        const name = (actor?.display_name as string) || (actor?.handle ? `@${actor.handle as string}` : "Someone");
        await sendSmartPush(
          senderId,
          {
            title: `${name} reacted ${reactedEmoji} to your message`,
            body: "Open the chat to see it.",
            genericBody: "New activity in your messages",
            url: `/messages/${conversationId}`,
            icon: (actor?.avatar_url as string | null) ?? undefined,
            tag: `msg-react:${id}`,
            conversationId,
          },
          "medium",
          "social",
          // 0042's `notify_on_message_reaction` trigger already wrote the row —
          // see the comment above this block. Recording again here would show
          // the same reaction twice in the Notification Center.
          "already-recorded",
        );
      } catch {
        /* push is best-effort */
      }
    });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Bad id." }, { status: 400 });

  // Website cookie or the native app's Bearer token; either way the client acts as the member (RLS applies).
  const { supabase, user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const { error } = await supabase.from("message_reactions").delete().eq("message_id", id).eq("user_id", user.id);
  if (error) return NextResponse.json({ error: "Couldn't remove." }, { status: 500 });
  return NextResponse.json({ ok: true });
}

interface Reactor {
  emoji: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
}

/** GET /api/messages/msg/[id]/reactions — who reacted, with which emoji (members only). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ reactors: [] }, { status: 400 });

  // Website cookie or the native app's Bearer token; the route resolves the member from either.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ reactors: [] }, { status: 401 });

  try {
    const db = createAdminClient();
    const { data: msg } = await db.from("messages").select("conversation_id").eq("id", id).maybeSingle();
    if (!msg) return NextResponse.json({ reactors: [] });
    const { data: membership } = await db
      .from("conversation_members")
      .select("user_id")
      .eq("conversation_id", msg.conversation_id)
      .eq("user_id", user.id)
      .is("left_at", null)
      .maybeSingle();
    if (!membership) return NextResponse.json({ reactors: [] }, { status: 403 });

    const { data: rows } = await db.from("message_reactions").select("user_id, emoji").eq("message_id", id).limit(200);
    const list = (rows ?? []) as { user_id: string; emoji: string }[];
    if (list.length === 0) return NextResponse.json({ reactors: [] });

    const ids = [...new Set(list.map((r) => r.user_id))];
    const { data: profs } = await db.from("profiles").select("id, handle, display_name, avatar_url, is_suspended, is_hidden").in("id", ids);
    const friends = await friendIdSet(user.id);
    const byId = new Map<string, { handle: string; displayName: string; avatarUrl: string | null }>();
    for (const p of (profs ?? []) as Record<string, unknown>[]) {
      if (!p.handle) continue;
      // A hidden friend's reaction still shows to their friends (0082).
      if (!isAccountVisibleTo(flagsOf(p), relationTo(p.id as string, user.id, friends))) continue;
      byId.set(p.id as string, {
        handle: p.handle as string,
        displayName: (p.display_name as string) || `@${p.handle as string}`,
        avatarUrl: (p.avatar_url as string) ?? null,
      });
    }
    const reactors: Reactor[] = [];
    for (const r of list) {
      const card = byId.get(r.user_id);
      if (!card) continue;
      reactors.push({ emoji: r.emoji || "❤️", ...card });
    }
    return NextResponse.json({ reactors }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ reactors: [] });
  }
}
