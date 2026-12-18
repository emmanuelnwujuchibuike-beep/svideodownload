import { NextResponse } from "next/server";

import { advanceOrder } from "@/lib/store/fulfil";
import { memberOrder } from "@/lib/store/orders";
import { storeReadLimiter } from "@/lib/rate-limit";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/store/orders/:id — one of the member's own orders. While it is still being secured and its next check is
 * due, the supplier is asked once (by the order's own reference — never a new purchase), so the page updates without
 * a refresh. The browser asks only while the page is open, with backoff. No code here: see /reveal.
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  // Website cookie or the native app's Bearer token; either is verified with getUser.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const burst = await storeReadLimiter.limit(`store-read:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many requests — wait a moment." }, { status: 429 });
  let order = await memberOrder(user.id, id);
  if (!order) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (order.stage === "confirming_payment" || order.stage === "processing" || order.stage === "securing_code") {
    const r = await advanceOrder(order.id);
    if (r.changed) order = (await memberOrder(user.id, id)) ?? order;
  }
  return NextResponse.json({ order }, { headers: { "cache-control": "private, no-store" } });
}
