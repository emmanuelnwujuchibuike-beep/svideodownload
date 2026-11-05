import { NextResponse } from "next/server";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST — the chat screen reports its own layout when its header has landed under the clock, on an admin's phone only
 * (owner, 2026-11-05: "why do I have to do all those set up just so the chat header doesn't cross the safe area").
 * No taps, no screenshot: the phone sends the measurement by itself (features/social/thread-layout-capture.ts) and it
 * is kept in the `settings` row `chat_layout_captures`, the last 20. Measures only — nothing on screen changes.
 */
const KEY = "chat_layout_captures";

export async function POST(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const body = (await request.json().catch(() => null)) as { capture?: unknown; reason?: unknown } | null;
  const capture = typeof body?.capture === "string" ? body.capture.slice(0, 4000) : null;
  if (!capture) return NextResponse.json({ ok: false }, { status: 400 });
  const db = createAdminClient();
  const { data } = await db.from("settings").select("value").eq("key", KEY).maybeSingle();
  const prev = Array.isArray((data?.value as { items?: unknown[] } | null)?.items) ? ((data!.value as { items: unknown[] }).items) : [];
  const item = { at: new Date().toISOString(), reason: String(body?.reason ?? "").slice(0, 80), ua: (request.headers.get("user-agent") ?? "").slice(0, 200), capture };
  await db.from("settings").upsert({ key: KEY, value: { items: [item, ...prev].slice(0, 20) } }, { onConflict: "key" });
  return NextResponse.json({ ok: true });
}
