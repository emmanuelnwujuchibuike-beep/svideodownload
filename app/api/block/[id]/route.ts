import { NextResponse } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCOPES = ["messaging", "status", "calls"] as const;
type RestrictionScope = (typeof SCOPES)[number];

async function requireUser(request: Request) {
  // Website cookie or the native app's Bearer token; either way the client acts as the member (RLS applies).
  const { supabase, user } = await getRequestSupabase(request);
  return user;
}

/** Body is optional — `{}`/omitted keeps the original full-block behavior. */
async function readScope(req: Request): Promise<{ scope: RestrictionScope | "all" | null; hours: number | null }> {
  try {
    const body = (await req.json()) as { scope?: string; hours?: number };
    // 0232 (Part 17): a temporary block lifts by itself after 1 hour to 30 days
    const hours = typeof body?.hours === "number" && Number.isInteger(body.hours) && body.hours >= 1 && body.hours <= 720 ? body.hours : null;
    if (!body?.scope || body.scope === "all") return { scope: "all", hours };
    return { scope: (SCOPES as readonly string[]).includes(body.scope) ? (body.scope as RestrictionScope) : null, hours: null };
  } catch {
    return { scope: "all", hours: null }; // no/empty body — the pre-existing full-block call shape
  }
}

/**
 * POST /api/block/:id — `{ scope: "messaging" | "status" | "calls" }` adds
 * ONE granular restriction (`user_restrictions`, migration 0076) without a
 * full block. Omitted/`"all"` is the original full block: also removes any
 * follow edges in BOTH directions (a block severs the relationship). Done
 * with the service role so the other user's edge can be cleared too.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Bad id." }, { status: 400 });

  const user = await requireUser(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (user.id === id) return NextResponse.json({ error: "You can't block yourself." }, { status: 400 });

  const { scope, hours } = await readScope(request);
  if (scope === null) return NextResponse.json({ error: "Bad scope." }, { status: 400 });

  try {
    const db = createAdminClient();
    if (scope !== "all") {
      await db.from("user_restrictions").upsert(
        { restrictor_id: user.id, restricted_id: id, scope },
        { onConflict: "restrictor_id,restricted_id,scope" },
      );
      return NextResponse.json({ ok: true, restricted: scope });
    }
    await db.from("blocks").upsert(
      { blocker_id: user.id, blocked_id: id },
      { onConflict: "blocker_id,blocked_id" },
    );
    // temporary: the reconcile cron lifts it when it ends (before 0232 runs, the block simply stays)
    if (hours) await db.from("blocks").update({ expires_at: new Date(Date.now() + hours * 3_600_000).toISOString() }).eq("blocker_id", user.id).eq("blocked_id", id).then(undefined, () => {});
    else await db.from("blocks").update({ expires_at: null }).eq("blocker_id", user.id).eq("blocked_id", id).then(undefined, () => {});
    // Sever follows both ways (trigger keeps the counts correct).
    await db
      .from("follows")
      .delete()
      .or(
        `and(follower_id.eq.${user.id},following_id.eq.${id}),and(follower_id.eq.${id},following_id.eq.${user.id})`,
      );
    /*
      Feature 19 · Part 2 (found 2026-10-10): a block left the friend graph intact —
      a pending request from the blocked person stayed in the blocker's list and a
      friendship outlived the block. A block now closes both: pending requests
      either way are cancelled, and the friendship (with its stars) ends.
    */
    const now = new Date().toISOString();
    const [low, high] = user.id < id ? [user.id, id] : [id, user.id];
    await Promise.all([
      db
        .from("friend_requests")
        .update({ status: "cancelled", responded_at: now })
        .eq("status", "pending")
        .or(`and(sender_id.eq.${user.id},receiver_id.eq.${id}),and(sender_id.eq.${id},receiver_id.eq.${user.id})`),
      db.from("friendships").delete().eq("user_low", low).eq("user_high", high),
      db
        .from("friend_favorites")
        .delete()
        .or(`and(user_id.eq.${user.id},friend_id.eq.${id}),and(user_id.eq.${id},friend_id.eq.${user.id})`),
    ]);
    return NextResponse.json({ ok: true, blocked: true });
  } catch {
    return NextResponse.json({ error: "Couldn't block." }, { status: 500 });
  }
}

/** DELETE /api/block/:id — `{ scope }` removes one restriction; omitted/`"all"` unblocks fully. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Bad id." }, { status: 400 });

  const user = await requireUser(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const { scope } = await readScope(request);
  if (scope === null) return NextResponse.json({ error: "Bad scope." }, { status: 400 });

  try {
    const db = createAdminClient();
    if (scope !== "all") {
      await db.from("user_restrictions").delete().eq("restrictor_id", user.id).eq("restricted_id", id).eq("scope", scope);
      return NextResponse.json({ ok: true, restricted: false, scope });
    }
    await db.from("blocks").delete().eq("blocker_id", user.id).eq("blocked_id", id);
    return NextResponse.json({ ok: true, blocked: false });
  } catch {
    return NextResponse.json({ error: "Couldn't unblock." }, { status: 500 });
  }
}

/**
 * GET /api/block/:id — current restriction state, for the chat options
 * sheet. `blocked`/`messaging`/`status`/`calls` are the VIEWER's OWN choices
 * (drives the sheet's toggle states). `callsUnavailable` is a separate,
 * bidirectional check (either party blocked, or either party restricted
 * `calls`) — used by ThreadHeader to hide the voice/video placeholder
 * buttons, since a restriction either person has set should hide them for
 * both, not just reflect the viewer's own toggle.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Bad id." }, { status: 400 });

  const user = await requireUser(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  try {
    const db = createAdminClient();
    const [{ data: blockRow }, { data: restrictionRows }, { count: eitherBlocked }, { count: eitherCallsRestricted }] = await Promise.all([
      db.from("blocks").select("blocker_id").eq("blocker_id", user.id).eq("blocked_id", id).maybeSingle(),
      db.from("user_restrictions").select("scope").eq("restrictor_id", user.id).eq("restricted_id", id),
      db
        .from("blocks")
        .select("blocker_id", { head: true, count: "exact" })
        .or(`and(blocker_id.eq.${user.id},blocked_id.eq.${id}),and(blocker_id.eq.${id},blocked_id.eq.${user.id})`),
      db
        .from("user_restrictions")
        .select("restrictor_id", { head: true, count: "exact" })
        .eq("scope", "calls")
        .or(`and(restrictor_id.eq.${user.id},restricted_id.eq.${id}),and(restrictor_id.eq.${id},restricted_id.eq.${user.id})`),
    ]);
    const scopes = new Set((restrictionRows ?? []).map((r) => r.scope as RestrictionScope));
    return NextResponse.json({
      blocked: !!blockRow,
      messaging: scopes.has("messaging"),
      status: scopes.has("status"),
      calls: scopes.has("calls"),
      callsUnavailable: (eitherBlocked ?? 0) > 0 || (eitherCallsRestricted ?? 0) > 0,
    });
  } catch {
    return NextResponse.json({ error: "Couldn't load." }, { status: 500 });
  }
}
