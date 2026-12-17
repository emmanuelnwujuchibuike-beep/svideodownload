import { NextResponse } from "next/server";

import { friendsOverview, runFriendRemindersSoon } from "@/lib/social/friends";
import { getRequestUser } from "@/lib/auth/request-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/friends — friends + pending requests for the signed-in user. */
export async function GET(request: Request) {
  // Website cookie or the native app's Bearer token.
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ friends: [], incoming: [], outgoing: [] });

  // Piggyback the smart "Start chatting 👋" reminders on this hot path so they
  // fire near-on-time without dedicated cron infra (self-throttled, idempotent).
  runFriendRemindersSoon();

  const overview = await friendsOverview(user.id);
  return NextResponse.json(overview, { headers: { "Cache-Control": "private, no-store" } });
}
