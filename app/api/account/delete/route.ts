import { NextResponse } from "next/server";

import { ACCOUNT_DELETION_GRACE_DAYS } from "@/lib/account/deletion";
import { accountFinancialBlockers, BLOCKER_COPY } from "@/lib/account/financial-retention";
import { writeAuditLog } from "@/lib/security/audit-log";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET — whether a deletion is currently requested, and when it'd actually purge. */
export async function GET(request: Request) {
  // Website cookie or the native app's Bearer token; either way the client acts as the member (RLS applies).
  const { supabase, user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const { data } = await supabase.from("profiles").select("deletion_requested_at").eq("id", user.id).maybeSingle();
  const requestedAt = data?.deletion_requested_at as string | null;
  const purgesAt = requestedAt ? new Date(new Date(requestedAt).getTime() + ACCOUNT_DELETION_GRACE_DAYS * 864e5).toISOString() : null;
  return NextResponse.json({ requestedAt, purgesAt });
}

/** POST — request account deletion. A grace period (not immediate) so a change of mind or a compromised-session mistake is recoverable. */
export async function POST(request: Request) {
  // Website cookie or the native app's Bearer token; either way the client acts as the member (RLS applies).
  const { supabase, user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  /*
    Frenz Coin Part 2 (H3): money first. An account that still holds withdrawable credits or earnings, or has a
    withdrawal or payment in flight, is not scheduled — the member would lose the money. The purge checks again before
    it runs (cron/purge-deleted-accounts). A check that cannot run does not block the REQUEST; it blocks the purge.
  */
  const money = await accountFinancialBlockers(user.id);
  if (money && !money.ok && money.reasons.length) {
    return NextResponse.json({ error: "Settle your money before deleting your account.", reasons: money.reasons.map((r) => BLOCKER_COPY[r]) }, { status: 409 });
  }

  const now = new Date().toISOString();
  const { error } = await supabase.from("profiles").update({ deletion_requested_at: now }).eq("id", user.id);
  if (error) return NextResponse.json({ error: "Couldn't request deletion." }, { status: 500 });

  await writeAuditLog({ userId: user.id, eventType: "account_deletion_requested", request });
  const purgesAt = new Date(new Date(now).getTime() + ACCOUNT_DELETION_GRACE_DAYS * 864e5).toISOString();
  return NextResponse.json({ ok: true, requestedAt: now, purgesAt });
}

/** DELETE — cancel a pending deletion request. */
export async function DELETE(request: Request) {
  // Website cookie or the native app's Bearer token; the route resolves the member from either.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const admin = createAdminClient();
  const { error } = await admin.from("profiles").update({ deletion_requested_at: null }).eq("id", user.id);
  if (error) return NextResponse.json({ error: "Couldn't cancel." }, { status: 500 });

  await writeAuditLog({ userId: user.id, eventType: "account_deletion_cancelled", request });
  return NextResponse.json({ ok: true });
}
