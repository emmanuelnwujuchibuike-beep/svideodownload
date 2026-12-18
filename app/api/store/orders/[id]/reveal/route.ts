import { NextResponse } from "next/server";

import { revealCode } from "@/lib/store/orders";
import { storeReadLimiter } from "@/lib/rate-limit";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/store/orders/:id/reveal — the delivered code, to the member who bought it and nobody else (0351). A POST
 * so no prefetch, cache or link preview can ever fetch it. Every reveal is logged (without the code).
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  // Website cookie or the native app's Bearer token; either is verified with getUser.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const burst = await storeReadLimiter.limit(`store-read:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many requests — wait a moment." }, { status: 429 });
  const r = await revealCode(id, { userId: user.id, admin: false });
  if (!r.ok) {
    const status = r.reason === "not_found" ? 404 : r.reason === "not_delivered" ? 409 : 503;
    return NextResponse.json({ error: r.reason === "not_delivered" ? "This code isn't ready yet." : r.reason === "not_found" ? "Not found." : "Your code can't be opened right now. Please try again." }, { status });
  }
  return NextResponse.json({ code: r.code.code, pin: r.code.pin ?? null, serial: r.code.serial ?? null }, { headers: { "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
}
