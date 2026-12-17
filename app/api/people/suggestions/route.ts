import { NextResponse } from "next/server";

import { isSuggestionFilter } from "@/lib/social/graph/suggestions";
import { peopleYouMayKnow } from "@/lib/social/people/engine";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/people/suggestions?filter=all|mutual|creators|… — People You May Know (Feature 19 · Part 6). Every person comes with the reason. */
export async function GET(req: Request) {
  // Website cookie or the native app's Bearer token; the client acts as the member (their contact matches, RLS).
  const { supabase, user } = await getRequestSupabase(req);
  if (!user) return NextResponse.json({ people: [] }, { status: 401 });
  const url = new URL(req.url);
  const f = url.searchParams.get("filter");
  const exclude = (url.searchParams.get("exclude") ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 100);
  const people = await peopleYouMayKnow(user.id, {
    filter: isSuggestionFilter(f) ? f : "all",
    limit: Number(url.searchParams.get("limit")) || 24,
    userClient: supabase,
    shuffle: url.searchParams.get("shuffle") === "1",
    exclude,
  });
  return NextResponse.json({ people }, { headers: { "Cache-Control": "private, no-store" } });
}
