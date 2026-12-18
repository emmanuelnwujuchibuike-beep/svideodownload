import { NextResponse } from "next/server";

import { getRequestSupabase } from "@/lib/supabase/request-client";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/messages/keys/:userId — another user's Secret Chat public key (Part 11b), or null if they've never generated one. Public by definition — any signed-in user may read it. */
export async function GET(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  // Website cookie or the native app's Bearer token; the route resolves the member from either.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });

  const { data } = await createAdminClient()
    .from("user_encryption_keys")
    .select("public_key")
    .eq("user_id", userId)
    .maybeSingle();

  return NextResponse.json({ ok: true, publicKey: data?.public_key ?? null });
}
