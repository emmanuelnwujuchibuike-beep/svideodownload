import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { adminOrderAction, adminOrders } from "@/lib/store/admin";
import { revealCode } from "@/lib/store/orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const STATUSES = ["reserved", "submitted", "processing", "uncertain", "review", "delivered", "failed", "refunded"] as const;

/** GET /api/admin/store/orders?status= — the order desk (no codes). */
export async function GET(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const status = new URL(request.url).searchParams.get("status");
  const filter = status && (STATUSES as readonly string[]).includes(status) ? status : null;
  return NextResponse.json({ orders: await adminOrders({ status: filter }) }, { headers: { "cache-control": "private, no-store" } });
}

const schema = z.object({ id: z.string().uuid(), action: z.enum(["recheck", "release", "refund", "reveal"]), note: z.string().trim().max(300).optional() }).strict();

/** POST — recheck, release (undelivered), refund (delivered) or reveal the code (logged as an admin access). */
export async function POST(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const { id, action, note } = parsed.data;
  if (action === "reveal") {
    const r = await revealCode(id, { userId: gate.user.id, admin: true });
    if (!r.ok) return NextResponse.json({ error: r.reason === "not_delivered" ? "No code was delivered for this order." : "The code can't be opened." }, { status: r.reason === "not_found" ? 404 : 409 });
    return NextResponse.json({ code: r.code.code, pin: r.code.pin ?? null, serial: r.code.serial ?? null }, { headers: { "cache-control": "private, no-store" } });
  }
  if ((action === "release" || action === "refund") && !note) return NextResponse.json({ error: "Write a short reason first." }, { status: 400 });
  const r = await adminOrderAction(id, action, gate.user.id, note ?? "");
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 409 });
}
