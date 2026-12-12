import { NextResponse } from "next/server";

import { downloadingNow } from "@/lib/social/downloading-now";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/social/downloading-now — real members downloading on Frenz right now, for the "Chat and meet others" prompt
 * (owner 2026-12-12; lib/social/downloading-now.ts decides who may appear). Signed-in members only: a guest is only ever
 * asked to sign in. Asked once, when the prompt is about to show — never on a page load.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const people = await downloadingNow(user.id).catch(() => []);
  return NextResponse.json({ people }, { headers: { "cache-control": "private, no-store" } });
}
