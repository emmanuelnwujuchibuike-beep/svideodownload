import { NextResponse } from "next/server";

import { getAdminUser } from "@/lib/admin/guard";
import { coinFinance } from "@/lib/coin/finance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET — the Frenz Coin finance overview for the admin (Financial Ecosystem 2.0, 0362): deposits by funding source
 * (Apple separate), spending by the five categories, refunds, withdrawals and what is outstanding, with the coins that
 * are never withdrawn (bought on iPhone, promotional) shown apart. Read-only.
 */
export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const out = await coinFinance();
  if (!out.ok) return NextResponse.json({ error: out.reason === "pending_migration" ? "Apply migration 0362 to see the finance overview." : "Couldn't load it." }, { status: 503 });
  return NextResponse.json(out.finance, { headers: { "Cache-Control": "private, no-store" } });
}
