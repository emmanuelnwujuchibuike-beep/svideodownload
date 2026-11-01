import { NextResponse } from "next/server";
import { z } from "zod";

import { auditAdminAction, requireFinancialAdmin } from "@/lib/admin/financial-gate";
import { requireAdminApi } from "@/lib/admin/require-admin";
import { EXCLUSIVE_AFFILIATE_BASES } from "@/lib/exclusive-affiliate/config";
import { affiliateDetail, setAffiliateTerms } from "@/lib/exclusive-affiliate/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "private, no-store" };

/** GET — one affiliate: the application, their figures, their last 50 commissions with review flags. Admins only. */
export async function GET(_req: Request, { params }: { params: Promise<{ userId: string }> }) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const { userId } = await params;
  const out = await affiliateDetail(userId);
  return out.ok ? NextResponse.json(out, { headers: NO_STORE }) : NextResponse.json({ error: out.error }, { status: out.status, headers: NO_STORE });
}

const body = z
  .object({
    rateBp: z.number().int().min(0).max(5000).nullable(),
    basis: z.enum(EXCLUSIVE_AFFILIATE_BASES).nullable(),
    fixedCents: z.number().int().min(0).max(100_000).nullable(),
  })
  .strict();

/**
 * POST { rateBp, basis, fixedCents } — this affiliate's own terms (null = the programme default). It changes what
 * future commissions pay, so it is a money action: a fresh password (lib/admin/financial-gate.ts) and an audit row.
 */
export async function POST(req: Request, { params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  const gate = await requireFinancialAdmin("xaff.terms", userId);
  if (!gate.ok) return gate.response;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid terms." }, { status: 400 });
  const out = await setAffiliateTerms({ userId, adminId: gate.user.id, ...parsed.data });
  await auditAdminAction(gate.user.id, out.ok ? "admin_xaff_terms_set" : "admin_xaff_terms_refused", "xaff.terms", userId, parsed.data);
  return out.ok ? NextResponse.json(out, { headers: NO_STORE }) : NextResponse.json({ error: out.error }, { status: out.status, headers: NO_STORE });
}
