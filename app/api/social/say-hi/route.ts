import { NextResponse } from "next/server";
import { z } from "zod";

import { getOrCreateConversation, sendMessage } from "@/lib/social/messages";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ to: z.string().uuid() });

/**
 * POST /api/social/say-hi {to} — "Hi" to someone from the "people who recently saved" page (owner 2026-12-12). The same
 * gate as any first message (canMessage inside getOrCreateConversation: blocks, their message privacy), then one "Hi"
 * in the direct chat. Answers the conversation id so the page can open it.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.to === user.id) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const conv = await getOrCreateConversation(user.id, parsed.data.to);
  if (!conv.ok) return NextResponse.json({ error: "You can't message this member." }, { status: 403 });
  const sent = await sendMessage(user.id, conv.id, "Hi");
  if (!sent.ok) return NextResponse.json({ error: "Couldn't send. Try again." }, { status: 502 });
  return NextResponse.json({ ok: true, conversationId: conv.id }, { headers: { "cache-control": "private, no-store" } });
}
