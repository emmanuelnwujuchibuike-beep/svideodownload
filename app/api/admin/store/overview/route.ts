import { NextResponse } from "next/server";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { financeOverview } from "@/lib/store/finance-overview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/store/overview[?refresh=bachs] — the financial overview. Bachs balances are the last stored reading
 * unless the admin asks for a fresh one (refresh=bachs calls GET /v1/balances once).
 */
export async function GET(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const refreshBachs = new URL(request.url).searchParams.get("refresh") === "bachs";
  const out = await financeOverview({ refreshBachs });
  if (!out) return NextResponse.json({ error: "Couldn't load the overview." }, { status: 503 });
  return NextResponse.json(out, { headers: { "cache-control": "private, no-store" } });
}
