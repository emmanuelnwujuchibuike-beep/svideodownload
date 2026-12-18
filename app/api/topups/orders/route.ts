import { after, NextResponse } from "next/server";
import { z } from "zod";

import { storeOrderLimiter } from "@/lib/rate-limit";
import { driveOrder, refreshSupplierBalance } from "@/lib/store/fulfil";
import { memberOrder } from "@/lib/store/orders";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestSupabase } from "@/lib/supabase/request-client";
import { ACCOUNT_NUMBER, inTopupCountry, isNigerianMobile, NIGERIA_ONLY, normalizeMobile } from "@/lib/topups/dtone-plans";
import { freshPlan, pricePlan, topupRefusal, topupsState } from "@/lib/topups/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// the fast path waits up to ~20 s for the operator, then the order continues in the background checks
export const maxDuration = 60;

const NO_STORE = { "cache-control": "private, no-store" };

const buySchema = z
  .object({
    planId: z.string().regex(/^\d{1,18}$/),
    /** a phone number (airtime, data) or an account / meter / smartcard number (a bill) */
    recipient: z.string().min(1).max(90),
    /** the price the member was SHOWN — the fresh server price must equal it, or nothing is taken */
    expectedCents: z.number().int().positive().max(100_000_00),
    /** one per tap of Pay: a double tap or a retry finds the first order */
    idempotencyKey: z.string().min(16).max(80).regex(/^[A-Za-z0-9_-]+$/),
  })
  .strict();

/**
 * POST /api/topups/orders — buy airtime, data or a bill from the Frenz Coin wallet (0358).
 *
 *   1. the member is authenticated, rate limited and the request validated
 *   2. the plan is read AGAIN from DT One and priced AGAIN here; the shown price must match it
 *   3. store_reserve_topup checks the switches and the balance and takes the coins with the order, in one
 *      transaction (idempotent per member + key)
 *   4. driveOrder sends it to DT One (credit_party_identifier = the recipient) and waits up to ~20 s
 *   5. the answer is the order as it stands; GET /api/store/orders/:id follows it after that
 *
 * Real-world goods, used outside the app, so they are paid from the wallet and never by in-app purchase.
 */
export async function POST(request: Request) {
  // Website cookie or the native app's Bearer token; either is verified with getUser.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const burst = await storeOrderLimiter.limit(`store-order:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many purchases at once — wait a moment." }, { status: 429 });
  const parsed = buySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const state = await topupsState();
  if (!state.ok) return NextResponse.json({ error: topupRefusal("supplier_paused"), reason: state.reason }, { status: 503, headers: NO_STORE });

  let plan;
  try {
    plan = await freshPlan(parsed.data.planId);
  } catch {
    return NextResponse.json({ error: "We couldn't reach the operator. Nothing was taken — try again." }, { status: 502, headers: NO_STORE });
  }
  if (!plan) return NextResponse.json({ error: "This plan isn't available any more.", reason: "unavailable" }, { status: 409, headers: NO_STORE });

  if (!inTopupCountry(plan)) return NextResponse.json({ error: NIGERIA_ONLY, reason: "country" }, { status: 400, headers: NO_STORE });
  const recipient = plan.recipient === "mobile_number" ? normalizeMobile(parsed.data.recipient) : parsed.data.recipient.trim();
  if (!recipient || (plan.recipient === "account_number" && !ACCOUNT_NUMBER.test(recipient))) {
    return NextResponse.json({ error: plan.recipient === "mobile_number" ? "Enter the number with its country code." : "Enter the account number.", reason: "invalid" }, { status: 400, headers: NO_STORE });
  }
  if (plan.recipient === "mobile_number" && !isNigerianMobile(recipient)) return NextResponse.json({ error: NIGERIA_ONLY, reason: "country" }, { status: 400, headers: NO_STORE });
  const priced = await pricePlan(plan, state);
  if (!priced) return NextResponse.json({ error: "This plan isn't available any more.", reason: "unavailable" }, { status: 409, headers: NO_STORE });
  if (priced.priceCents !== parsed.data.expectedCents) {
    return NextResponse.json({ error: topupRefusal("price_changed"), reason: "price_changed", priceCents: priced.priceCents }, { status: 409, headers: NO_STORE });
  }

  const { data, error } = await createAdminClient().rpc("store_reserve_topup", {
    p_user: user.id,
    p_idem: parsed.data.idempotencyKey,
    p_supplier: "dtone",
    p_supplier_product_id: plan.id,
    p_name: `${plan.operatorName} ${plan.name}`.slice(0, 200),
    p_service: plan.service,
    p_operator: plan.operatorName,
    p_recipient_kind: plan.recipient,
    p_recipient: recipient,
    p_face_minor: plan.faceMinor,
    p_face_currency: plan.faceCurrency,
    p_country: null,
    p_price_cents: priced.priceCents,
  });
  if (error) {
    console.error("[topups] reserve failed", { code: error.code });
    return NextResponse.json({ error: "Purchases aren't available right now." }, { status: 503, headers: NO_STORE });
  }
  const r = (data ?? {}) as { ok?: boolean; reason?: string; order_id?: string; available?: number; needed?: number };
  if (!r.ok || !r.order_id) {
    const reason = r.reason ?? "unavailable";
    const status = reason === "insufficient" ? 402 : reason === "idempotency_conflict" ? 409 : reason === "invalid" ? 400 : 403;
    return NextResponse.json({ error: topupRefusal(reason), reason, ...(reason === "insufficient" ? { availableCents: r.available, neededCents: r.needed } : {}) }, { status, headers: NO_STORE });
  }

  const status = await driveOrder(r.order_id, 20_000);
  const order = await memberOrder(user.id, r.order_id);
  if (status === "delivered") after(() => refreshSupplierBalance("dtone").then(() => undefined));
  return NextResponse.json({ order }, { status: 200, headers: NO_STORE });
}
