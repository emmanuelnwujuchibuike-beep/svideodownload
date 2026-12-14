import { after, NextResponse } from "next/server";

import { aphroGiftConfig } from "@/lib/store/config";
import { advanceOrder } from "@/lib/store/fulfil";
import { verifyAphroSignature } from "@/lib/store/suppliers/aphrogift";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/store/webhooks/aphrogift — Aphro Gift order events (0351).
 *
 *   1. X-Aphro-Signature (t=…,v1=… over "{t}.{raw body}", 300 s) must verify, or 401 and nothing is read.
 *   2. Each event id is taken once (store_supplier_events).
 *   3. The event is only a NUDGE: the order is found by the supplier order id and advanced the usual way, which asks
 *      Aphro Gift for the order and reveals the code itself. Nothing in the body is trusted as a delivery (codes are
 *      never in webhooks anyway).
 */
export async function POST(request: Request) {
  const cfg = aphroGiftConfig();
  if (!cfg.webhookSecret) return NextResponse.json({ error: "Not configured" }, { status: 503 });
  const raw = await request.text();
  if (!verifyAphroSignature(raw, request.headers.get("x-aphro-signature"), cfg.webhookSecret)) return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  let ev: { id?: unknown; type?: unknown; data?: { order?: { id?: unknown } | null; itemId?: unknown } };
  try {
    ev = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad payload" }, { status: 400 });
  }
  const id = typeof ev.id === "string" ? ev.id.slice(0, 120) : null;
  const type = typeof ev.type === "string" ? ev.type.slice(0, 60) : "";
  if (!id || type === "ping") return NextResponse.json({ received: true });

  const db = createAdminClient();
  const { error: dupErr } = await db.from("store_supplier_events").insert({ supplier_id: "aphrogift", event_id: id, type });
  if (dupErr) {
    if (dupErr.code === "23505") return NextResponse.json({ received: true, duplicate: true });
    return NextResponse.json({ error: "Retry" }, { status: 500 });
  }
  const orderId = ev.data?.order && (typeof ev.data.order.id === "string" || typeof ev.data.order.id === "number") ? String(ev.data.order.id) : null;
  if (!orderId) return NextResponse.json({ received: true, ignored: "no order" });
  const { data } = await db.from("store_orders").select("id").eq("supplier_id", "aphrogift").eq("supplier_order_id", orderId).maybeSingle();
  const ours = (data as { id: string } | null)?.id;
  if (!ours) {
    await db.from("store_supplier_events").update({ outcome: "unknown_order" }).eq("supplier_id", "aphrogift").eq("event_id", id);
    return NextResponse.json({ received: true, ignored: "unknown order" });
  }
  // answer within the supplier's timeout; the order is advanced right after
  after(async () => {
    const r = await advanceOrder(ours, { force: true });
    await db.from("store_supplier_events").update({ outcome: r.status }).eq("supplier_id", "aphrogift").eq("event_id", id);
  });
  return NextResponse.json({ received: true });
}
