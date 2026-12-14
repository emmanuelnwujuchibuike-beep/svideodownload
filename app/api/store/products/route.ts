import { NextResponse } from "next/server";

import { listStoreProducts } from "@/lib/store/orders";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/store/products — the digital codes a signed-in member can buy (0351): name, face value, redemption country,
 * instructions and the wallet price. Never a wholesale price, a supplier id or a code.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const products = await listStoreProducts();
  if (!products) return NextResponse.json({ error: "Couldn't load the store." }, { status: 503 });
  return NextResponse.json({ products }, { headers: { "cache-control": "private, no-store" } });
}
