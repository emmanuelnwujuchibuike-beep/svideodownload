import { NextResponse } from "next/server";

import { getAdminUser } from "@/lib/admin/guard";
import { fetchVisitors } from "@/lib/admin/person";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/visitors?hours=1 — everyone active in the window, signed in OR anonymous, with their newest network
 * address and network, for Live activity (owner, 2026-11-27: "live activity should also have same details and
 * banning for all users including anonymous users"). Polled only while that section is on screen (useAdminLive).
 */
export async function GET(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const hoursRaw = Number(new URL(request.url).searchParams.get("hours"));
  const roster = await fetchVisitors(Number.isFinite(hoursRaw) && hoursRaw > 0 ? hoursRaw : undefined);
  return NextResponse.json(roster, { headers: { "Cache-Control": "no-store" } });
}
