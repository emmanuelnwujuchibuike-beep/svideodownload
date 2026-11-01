import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { ADMIN_ACTIONS, decideAffiliate, listAffiliates } from "@/lib/exclusive-affiliate/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "private, no-store" };

/**
 * /api/admin/exclusive-affiliates — Admin → Monetization → Exclusive affiliates (spec B + I). Admins only (404 to anyone
 * else, 423 while the dashboard is locked).
 *   GET  ?status=&q=                                  applications and affiliates (pending first) + programme analytics
 *   POST { userId, action, reason?, note? }           approve · reject · suspend · reactivate — server-side, audited
 *                                                      (financial_audit_log) by xaff_admin_decide; the member is emailed
 */
export async function GET(req: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const sp = new URL(req.url).searchParams;
  const out = await listAffiliates({ status: sp.get("status"), q: sp.get("q") });
  return out.ok ? NextResponse.json({ rows: out.rows, summary: out.summary }, { headers: NO_STORE }) : NextResponse.json({ error: out.error }, { status: out.status, headers: NO_STORE });
}

const body = z
  .object({
    userId: z.string().uuid(),
    action: z.enum(ADMIN_ACTIONS),
    reason: z.string().trim().max(500).nullable().optional(),
    note: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export async function POST(req: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const out = await decideAffiliate({ userId: parsed.data.userId, action: parsed.data.action, adminId: gate.user.id, reason: parsed.data.reason ?? null, note: parsed.data.note ?? null });
  return out.ok ? NextResponse.json(out, { headers: NO_STORE }) : NextResponse.json({ error: out.error }, { status: out.status, headers: NO_STORE });
}
