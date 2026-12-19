import { NextResponse } from "next/server";

import { applyNotification } from "@/lib/apple/transactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/apple/notifications — App Store Server Notifications V2 (set this URL in App Store Connect → App
 * Information → App Store Server Notifications, Production and Sandbox). The body is { signedPayload }, a JWS that is
 * verified against Apple's root before anything is read from it (lib/apple/transactions.ts). Renewals, expiries,
 * refunds and revocations land here. One row per notificationUUID (payment_provider_events), so a redelivery does
 * nothing twice. Answers 200 for anything processed or already processed, so Apple stops retrying; 400 for a payload
 * that isn't Apple's; 503 when switched off or the database is down, so Apple retries later.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { signedPayload?: unknown } | null;
  if (typeof body?.signedPayload !== "string" || body.signedPayload.length > 200_000) return NextResponse.json({ ok: false }, { status: 400 });
  const out = await applyNotification(body.signedPayload);
  if (out.ok) return NextResponse.json({ ok: true });
  if (out.reason === "duplicate") return NextResponse.json({ ok: true, duplicate: true });
  if (out.reason === "disabled" || out.reason === "unavailable") return NextResponse.json({ ok: false }, { status: 503 });
  console.warn("[apple] notification refused", { reason: out.reason });
  return NextResponse.json({ ok: false }, { status: 400 });
}
