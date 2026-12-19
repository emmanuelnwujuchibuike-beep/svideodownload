import { NextResponse } from "next/server";
import { z } from "zod";

import { messageLimiter } from "@/lib/rate-limit";
import { getOrCreateConversation, sendMessage } from "@/lib/social/messages";
import { INQUIRY_OPENER, inquiryClientId } from "@/lib/sub/inquiry-rules";
import { getSubSettings } from "@/lib/sub/server";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ creatorId: z.string().uuid() }).strict();

/**
 * POST /api/sub/inquire { creatorId } — Inquire about a creator's Exclusive (0360, owner 2026-12-18). Only for a
 * creator whose price is set "as inquiry" with an auto message. Opens (or finds) the 1:1 chat under every
 * direct-message rule (blocks, the creator's message setting), posts the member's opener and then the creator's own
 * auto message in the creator's name, and answers the chat to open. Tapping again the same day posts nothing new
 * (one idempotency key per member, creator and day). Moves no money. Website cookie or the app's Bearer token.
 */
export async function POST(request: Request) {
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in to inquire." }, { status: 401 });
  const burst = await messageLimiter.limit(`inquire:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many messages — wait a moment." }, { status: 429 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const { creatorId } = parsed.data;
  if (creatorId === user.id) return NextResponse.json({ error: "This is your own Exclusive." }, { status: 400 });

  const s = await getSubSettings(creatorId);
  if (!s.ready || !s.active || s.pricingMode !== "inquiry" || !s.inquiryMessage) {
    return NextResponse.json({ error: "This creator isn't taking inquiries right now.", reason: "not_inquiry" }, { status: 409 });
  }
  const conv = await getOrCreateConversation(user.id, creatorId);
  if (!conv.ok) return NextResponse.json({ error: "You can't message this creator." }, { status: 403 });

  const opener = await sendMessage(user.id, conv.id, INQUIRY_OPENER, { clientId: inquiryClientId(user.id, creatorId, "opener") });
  if (!opener.ok) return NextResponse.json({ error: "Couldn't send your inquiry. Try again." }, { status: 502 });
  // the creator's auto message, in their name — only after the member's own opener is in the chat
  const auto = await sendMessage(creatorId, conv.id, s.inquiryMessage, { clientId: inquiryClientId(user.id, creatorId, "auto") });
  return NextResponse.json({ conversationId: conv.id, autoSent: auto.ok }, { headers: { "cache-control": "private, no-store" } });
}
