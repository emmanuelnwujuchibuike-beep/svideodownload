import { NextResponse } from "next/server";
import { z } from "zod";

import { auditAdminAction, requireFinancialAdmin } from "@/lib/admin/financial-gate";
import { COMMISSION_ACTIONS, commissionAction } from "@/lib/exclusive-affiliate/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ id: z.string().uuid(), action: z.enum(COMMISSION_ACTIONS), note: z.string().trim().min(3).max(300) }).strict();

/**
 * POST { id, action, note } — one Exclusive affiliate commission:
 *   cancel        not yet paid into the balance → cancelled, no money moves
 *   reverse       any state → reversed; money already paid in is taken back from available, the rest is SUB debt
 *   clear_review  the review hold (a fraud flag) is cleared; the sweep releases it once its hold period is over
 * Moves money: a fresh password (lib/admin/financial-gate.ts), the SQL's own audit row, and this route's.
 */
export async function POST(req: Request) {
  const gate = await requireFinancialAdmin("xaff.commission", null);
  if (!gate.ok) return gate.response;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Give a reason of at least 3 characters." }, { status: 400 });
  const out = await commissionAction({ id: parsed.data.id, action: parsed.data.action, adminId: gate.user.id, note: parsed.data.note });
  await auditAdminAction(gate.user.id, out.ok ? `admin_xaff_${parsed.data.action}` : `admin_xaff_${parsed.data.action}_refused`, "xaff.commission", parsed.data.id, {});
  return out.ok ? NextResponse.json(out, { headers: { "cache-control": "private, no-store" } }) : NextResponse.json({ error: out.error }, { status: out.status });
}
