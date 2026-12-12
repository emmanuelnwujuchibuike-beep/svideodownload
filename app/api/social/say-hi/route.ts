import { after, NextResponse } from "next/server";
import { z } from "zod";

import { getOrCreateConversation, sendMessage } from "@/lib/social/messages";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ to: z.string().uuid() });

/**
 * POST /api/social/say-hi {to} — "Hi" to someone from the "people who recently saved" page (owner 2026-12-12). The same
 * gate as any first message (canMessage inside getOrCreateConversation: blocks, a hidden account, messages switched
 * off), then one "Hi" in the direct chat. Answers the conversation id so the page can open it.
 *
 * A MESSAGE REQUEST, not a failure (owner, same day: "hi doesn't send because the user haven't accepted, but the hi
 * should go as message request rather than failing"): when the recipient only takes messages from people they follow
 * and does not follow the sender, the chat opens anyway (`allowRequest`) and the recipient gets the request notice —
 * the sender's name, never the message (lib/social/message-request.ts) — exactly as any first message from a stranger.
 * `request: true` in the answer tells the page to say "Sent as a request".
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.to === user.id) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const to = parsed.data.to;
  const conv = await getOrCreateConversation(user.id, to, { allowRequest: true });
  if (!conv.ok) return NextResponse.json({ error: "You can't message this member." }, { status: 403 });
  const sent = await sendMessage(user.id, conv.id, "Hi");
  if (!sent.ok) return NextResponse.json({ error: "Couldn't send. Try again." }, { status: 502 });

  // is it a request for them? (not following back, not friends, never replied) — then their request notice
  const { isMessageRequest, notifyMessageRequest } = await import("@/lib/social/message-request");
  const db = createAdminClient();
  const input = { recipientId: to, senderId: user.id, conversationId: conv.id, conversationType: "direct" };
  const isRequest = await isMessageRequest(db, input).catch(() => true);
  if (isRequest && !sent.duplicate) {
    after(async () => {
      const { data: me } = await db.from("profiles").select("display_name, handle, avatar_url").eq("id", user.id).maybeSingle();
      await notifyMessageRequest(db, {
        ...input,
        sender: {
          name: (me?.display_name as string) || (me?.handle ? `@${me.handle as string}` : "Someone"),
          handle: (me?.handle as string | null | undefined) ?? null,
          avatarUrl: (me?.avatar_url as string | null | undefined) ?? null,
        },
      }).catch(() => undefined);
    });
  }
  return NextResponse.json({ ok: true, conversationId: conv.id, request: isRequest }, { headers: { "cache-control": "private, no-store" } });
}
