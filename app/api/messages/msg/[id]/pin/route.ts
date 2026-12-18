import { NextResponse } from "next/server";

import { setMessagePinned } from "@/lib/social/messages";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function requireUser(request: Request) {
  // Website cookie or the native app's Bearer token.
  const { user } = await getRequestSupabase(request);
  return user;
}

/** POST /api/messages/msg/[id]/pin — any active member pins a message. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Bad id." }, { status: 400 });
  const user = await requireUser(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const res = await setMessagePinned(user.id, id, true);
  if (!res.ok) return NextResponse.json({ error: "Couldn't pin." }, { status: 400 });
  return NextResponse.json({ ok: true });
}

/** DELETE — unpin. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Bad id." }, { status: 400 });
  const user = await requireUser(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const res = await setMessagePinned(user.id, id, false);
  if (!res.ok) return NextResponse.json({ error: "Couldn't unpin." }, { status: 400 });
  return NextResponse.json({ ok: true });
}
