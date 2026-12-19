import { after, NextResponse } from "next/server";
import { z } from "zod";

import { coinPayMessage, restrictedCoinReason } from "@/lib/coin/pay-with-coins";
import { platformOf } from "@/lib/payments/eligibility";
import { isSupplierId } from "@/lib/store/config";
import { driveOrder, refreshSupplierBalance } from "@/lib/store/fulfil";
import { memberOrder, memberOrders, reserveMessage } from "@/lib/store/orders";
import { storeOrderLimiter, storeReadLimiter } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// the fast path waits up to ~20 s for the supplier, then the order continues in the background checks
export const maxDuration = 60;

const NO_STORE = { "cache-control": "private, no-store" };

/** GET /api/store/orders — the member's own digital code orders (purchase history). No codes. */
export async function GET(request: Request) {
  // Website cookie or the native app's Bearer token; either is verified with getUser.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const burst = await storeReadLimiter.limit(`store-read:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many requests — wait a moment." }, { status: 429 });
  const orders = await memberOrders(user.id);
  if (!orders) return NextResponse.json({ error: "Couldn't load your orders." }, { status: 503 });
  return NextResponse.json({ orders }, { headers: NO_STORE });
}

const buySchema = z
  .object({
    productId: z.string().uuid(),
    /** the price the member was SHOWN — the server's own price must equal it, or nothing is taken */
    expectedCents: z.number().int().positive().max(100_000_00),
    /** the redemption country the member confirmed — null when the product names none (0352) */
    country: z.string().regex(/^[A-Za-z]{2}$/).nullable(),
    /** one per tap of Buy: a double tap or a retry finds the first order */
    idempotencyKey: z.string().min(16).max(80).regex(/^[A-Za-z0-9_-]+$/),
  })
  .strict();

/**
 * POST /api/store/orders — buy a digital code from the Frenz Coin wallet (owner spec Phase 5).
 *
 *   1. the member is authenticated, rate limited and the request validated
 *   2. store_reserve_order checks the product, its CURRENT server price, the redemption country and the balance, and
 *      takes the coins with the order in one transaction (idempotent per member + key)
 *   3. driveOrder submits to the supplier and waits up to ~20 s for the code
 *   4. the answer is the order as it stands — delivered, or still being secured (the page keeps checking)
 */
export async function POST(request: Request) {
  // Website cookie or the native app's Bearer token; either is verified with getUser.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const burst = await storeOrderLimiter.limit(`store-order:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many purchases at once — wait a moment." }, { status: 429 });
  const parsed = buySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  // 0362 (owner, Q4): in the iPhone app a code is sold only once it is classed digital_voucher, and is paid only with
  // Frenz Coin bought through Apple (store_reserve_order_ios). Unclassed codes stay on the website and Android.
  const inApp = platformOf(request) === "ios";
  if (inApp) {
    const { data: p } = await createAdminClient().from("store_products").select("ios_class").eq("id", parsed.data.productId).maybeSingle();
    if ((p as { ios_class?: string } | null)?.ios_class !== "digital_voucher") {
      return NextResponse.json({ error: "This item isn't available in the iPhone app.", code: "NOT_ON_THIS_PLATFORM" }, { status: 403, headers: NO_STORE });
    }
  }
  const { data, error } = await createAdminClient().rpc(inApp ? "store_reserve_order_ios" : "store_reserve_order", {
    p_user: user.id,
    p_product: parsed.data.productId,
    p_idem: parsed.data.idempotencyKey,
    p_expected_cents: parsed.data.expectedCents,
    p_country: parsed.data.country ? parsed.data.country.toUpperCase() : null,
  });
  if (error) {
    const restricted = restrictedCoinReason(error.message);
    if (restricted) return NextResponse.json({ error: coinPayMessage(restricted), reason: restricted }, { status: 402, headers: NO_STORE });
    console.error("[store] reserve failed", { code: error.code });
    return NextResponse.json({ error: "Purchases aren't available right now." }, { status: 503 });
  }
  const r = (data ?? {}) as { ok?: boolean; reason?: string; order_id?: string; price?: number; available?: number; needed?: number };
  if (!r.ok || !r.order_id) {
    const reason = r.reason ?? "unavailable";
    const status = reason === "insufficient" ? 402 : reason === "price_changed" || reason === "country_mismatch" || reason === "idempotency_conflict" ? 409 : reason === "invalid" ? 400 : 403;
    return NextResponse.json({ error: reserveMessage(reason), reason, ...(reason === "price_changed" ? { priceCents: r.price } : {}), ...(reason === "insufficient" ? { availableCents: r.available, neededCents: r.needed } : {}) }, { status, headers: NO_STORE });
  }

  const status = await driveOrder(r.order_id, 20_000);
  const order = await memberOrder(user.id, r.order_id);
  // the supplier balance moved: read it again after the answer is sent (a low-balance alert fires on the crossing)
  if (status === "delivered") {
    const { data: o } = await createAdminClient().from("store_orders").select("supplier_id").eq("id", r.order_id).maybeSingle();
    const sid = (o as { supplier_id?: string } | null)?.supplier_id;
    if (isSupplierId(sid)) after(() => refreshSupplierBalance(sid).then(() => undefined));
  }
  return NextResponse.json({ order }, { status: 200, headers: NO_STORE });
}
