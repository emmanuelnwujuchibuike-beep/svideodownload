import { NextResponse } from "next/server";

import { cacheDelete } from "@/lib/cache";
import { parseAudience, parseReplyRule, readStorySettings } from "@/lib/social/story-settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET   /api/stories/settings — the caller's story settings (0313), the defaults when never saved.
 * PATCH /api/stories/settings  { defaultAudience?, replies?, allowReshare? } — change any of them.
 *
 * Settings → Stories (owner, 2026-10-31: "build all story features professionally"). Written on the service
 * role for the caller's OWN row only (user_id = the session's user), like every story write since 0285.
 */
export async function GET(request: Request) {
  // Website cookie or the native app's Bearer token; the route resolves the member from either.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const settings = await readStorySettings(createAdminClient(), user.id);
  return NextResponse.json({ settings }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: Request) {
  // Website cookie or the native app's Bearer token; the route resolves the member from either.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const patch: Record<string, unknown> = {};
  if ("defaultAudience" in body) {
    const v = parseAudience(body.defaultAudience);
    if (!v) return NextResponse.json({ error: "Invalid audience." }, { status: 400 });
    patch.default_audience = v;
  }
  if ("replies" in body) {
    const v = parseReplyRule(body.replies);
    if (!v) return NextResponse.json({ error: "Invalid replies setting." }, { status: 400 });
    patch.replies = v;
  }
  if ("allowReshare" in body) {
    if (typeof body.allowReshare !== "boolean") return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    patch.allow_reshare = body.allowReshare;
  }
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });

  const db = createAdminClient();
  const { error } = await db.from("story_settings").upsert({ user_id: user.id, ...patch, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) {
    const missing = /story_settings|42P01|does not exist|schema cache/.test(error.message ?? "");
    return NextResponse.json({ error: missing ? "Story settings aren't available yet." : "Couldn't save that." }, { status: missing ? 503 : 500 });
  }
  // the member's own 20 s copy of the rings carries the reply rule — it must not lag
  await Promise.all((["all", "friends", "following", "creators"] as const).map((s) => cacheDelete(`stories:${user.id}:${s}`))).catch(() => {});
  return NextResponse.json({ ok: true, settings: await readStorySettings(db, user.id) });
}
