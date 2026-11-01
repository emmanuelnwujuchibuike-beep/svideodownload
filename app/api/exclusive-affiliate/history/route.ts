import { NextResponse } from "next/server";

import { commissionHistory } from "@/lib/exclusive-affiliate/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/exclusive-affiliate/history?cursor= — the session affiliate's own commissions, newest first, 20 a page. */
export async function GET(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const cursor = new URL(req.url).searchParams.get("cursor");
  const out = await commissionHistory(user.id, cursor && cursor.length <= 200 ? cursor : null);
  return out.ok ? NextResponse.json({ items: out.items, next: out.next }, { headers: { "cache-control": "private, no-store" } }) : NextResponse.json({ error: out.error }, { status: out.status });
}
