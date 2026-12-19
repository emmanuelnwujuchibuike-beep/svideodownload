import { NextResponse } from "next/server";

import { EXCLUSIVE_COIN_MESSAGE } from "@/lib/sub/wallet-pay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/sub/wallet-pay — RETIRED (Financial Ecosystem 2.0, owner 2026-12-19): "Exclusive Sub must not use Frenz
 * Coin." Exclusive Sub is its own financial system, bought on the website through BACHs (/api/sub/checkout), with its
 * own records, earnings and withdrawals. This answers every call with the reason, before reading anything, and 0362
 * refuses a coin payment for Exclusive in the database as well. Subscriptions already paid in coins run to their end.
 * The route stays so older app builds get a clear answer instead of a 404.
 */
export function POST() {
  return NextResponse.json({ ok: false, error: EXCLUSIVE_COIN_MESSAGE, code: "EXCLUSIVE_NOT_FROM_COIN" }, { status: 409 });
}
