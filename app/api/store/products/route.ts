import { NextResponse } from "next/server";

import { listStoreProducts } from "@/lib/store/orders";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/store/products — the digital codes a signed-in member can buy (0351): name, face value, redemption country,
 * instructions and the wallet price. Never a wholesale price, a supplier id or a code.
 */
export async function GET(request: Request) {
  // Website cookie or the native app's Bearer token; either is verified with getUser.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const products = await listStoreProducts();
  if (!products) return NextResponse.json({ error: "Couldn't load the store." }, { status: 503 });
  return NextResponse.json({ products }, { headers: { "cache-control": "private, no-store" } });
}
