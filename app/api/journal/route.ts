import { NextResponse } from "next/server";

import { getJournalEntries, writeJournalEntry } from "@/lib/social/journal";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/journal — the signed-in user's own recent entries, newest first.
 *  Always private; there is no path that returns another user's entries. */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const entries = await getJournalEntries(user.id);
  return NextResponse.json({ entries });
}

/** POST /api/journal — write a new private entry (lib/social/journal.ts writeJournalEntry, shared with the app). */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const r = await writeJournalEntry(user.id, body ?? {});
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
}
