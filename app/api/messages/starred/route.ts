import { NextResponse } from "next/server";

import { listStarredMessages } from "@/lib/social/message-search";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/messages/starred — everything the signed-in user has starred (Part 10). */
export async function GET(request: Request) {
  // Website cookie or the native app's Bearer token; the route resolves the member from either.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ items: [] }, { status: 401 });

  const items = await listStarredMessages(user.id);
  return NextResponse.json({ items }, { headers: { "Cache-Control": "private, no-store" } });
}
