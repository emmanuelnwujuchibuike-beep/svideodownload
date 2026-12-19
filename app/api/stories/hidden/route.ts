import { NextResponse } from "next/server";
import { z } from "zod";

import { cacheDelete } from "@/lib/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The most people one member can hide their stories from — a list, not a second block list. */
const MAX_HIDDEN = 1000;

/**
 * "Hide story from" (0313) — people who never see the caller's stories, whatever else is true.
 *
 *   GET     the caller's list, newest first, with each person's handle, name and photo
 *   POST    { userId }  add one person
 *   DELETE  { userId }  take one person off
 *
 * Only the caller's OWN list is read or written (owner_id = the session's user). It takes effect on the
 * hidden person's next ring load: the rings, views, replies and reshares all read the same table
 * (lib/social/stories.ts, story_view_access).
 */
async function me(request: Request) {
  // Website cookie or the native app's Bearer token; either way the client acts as the member (RLS applies).
  const { supabase, user } = await getRequestSupabase(request);
  return user;
}

const bustRingsOf = (userId: string) =>
  Promise.all((["all", "friends", "following", "creators"] as const).map((s) => cacheDelete(`stories:${userId}:${s}`))).catch(() => {});

export async function GET(request: Request) {
  const user = await me(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const db = createAdminClient();
  const { data, error } = await db.from("story_hidden_from").select("hidden_id, created_at").eq("owner_id", user.id).order("created_at", { ascending: false }).limit(MAX_HIDDEN);
  if (error) return NextResponse.json({ people: [] }, { headers: { "Cache-Control": "private, no-store" } });
  const ids = ((data ?? []) as { hidden_id: string }[]).map((r) => r.hidden_id);
  const people: { id: string; handle: string; displayName: string; avatarUrl: string | null }[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const slice = ids.slice(i, i + 150);
    const { data: profs } = await db.from("profiles").select("id, handle, display_name, avatar_url").in("id", slice);
    const byId = new Map(((profs ?? []) as { id: string; handle: string | null; display_name: string | null; avatar_url: string | null }[]).map((p) => [p.id, p]));
    for (const id of slice) {
      const p = byId.get(id);
      if (p?.handle) people.push({ id, handle: p.handle, displayName: p.display_name || `@${p.handle}`, avatarUrl: p.avatar_url ?? null });
    }
  }
  return NextResponse.json({ people }, { headers: { "Cache-Control": "private, no-store" } });
}

const bodySchema = z.object({ userId: z.string().uuid() });

export async function POST(request: Request) {
  const user = await me(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const { userId } = parsed.data;
  if (userId === user.id) return NextResponse.json({ error: "You always see your own stories." }, { status: 400 });
  const db = createAdminClient();
  const { count } = await db.from("story_hidden_from").select("hidden_id", { count: "exact", head: true }).eq("owner_id", user.id);
  if ((count ?? 0) >= MAX_HIDDEN) return NextResponse.json({ error: `You can hide your stories from up to ${MAX_HIDDEN} people.` }, { status: 400 });
  const { error } = await db.from("story_hidden_from").upsert({ owner_id: user.id, hidden_id: userId }, { onConflict: "owner_id,hidden_id", ignoreDuplicates: true });
  if (error) {
    const missing = /story_hidden_from|42P01|does not exist|schema cache/.test(error.message ?? "");
    return NextResponse.json({ error: missing ? "Hiding stories isn't available yet." : "Couldn't save that." }, { status: missing ? 503 : 500 });
  }
  // their cached rings must drop this member's ring now, not in 20 s
  await bustRingsOf(userId);
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const user = await me(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const { error } = await createAdminClient().from("story_hidden_from").delete().eq("owner_id", user.id).eq("hidden_id", parsed.data.userId);
  if (error) return NextResponse.json({ error: "Couldn't save that." }, { status: 500 });
  await bustRingsOf(parsed.data.userId);
  return NextResponse.json({ ok: true });
}
