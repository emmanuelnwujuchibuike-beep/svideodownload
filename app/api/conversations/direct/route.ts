import { NextResponse } from "next/server";
import { z } from "zod";

import { getOrCreateConversation } from "@/lib/social/messages";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ recipientId: z.string().uuid() });

/**
 * POST /api/conversations/direct — open (or create) the direct chat with one person and return its id.
 *
 * The website does this through the /messages/new/[id] page, which redirects; the native app has no
 * page to land on, so it asks here. Same function, same rules: blocks, message-request settings and
 * every other canMessage gate apply exactly as on the website.
 *
 * Someone who only takes messages from people they follow gets a MESSAGE REQUEST instead of a refusal (owner
 * 2026-12-19: "message should go through but sent to message request not showing error"): the chat opens, and the
 * recipient is told only that this person wants to message them (lib/social/message-request.ts) until they follow,
 * befriend or reply. Blocks, a hidden account and messages switched off still refuse — each with its own reason.
 */
export async function POST(request: Request) {
  // Website cookie or the native app's Bearer token; the route resolves the member from either.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success || parsed.data.recipientId === user.id) return NextResponse.json({ error: "Pick someone to message." }, { status: 400 });

  const res = await getOrCreateConversation(user.id, parsed.data.recipientId, { allowRequest: true });
  if (!res.ok) {
    const error = res.reason === "off" ? "They've turned off new messages." : res.reason === "blocked" ? "You can't message this person." : "This account can't get messages right now.";
    return NextResponse.json({ error, reason: res.reason }, { status: 403 });
  }
  return NextResponse.json({ ok: true, id: res.id });
}
