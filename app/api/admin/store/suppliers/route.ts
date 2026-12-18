import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { supplierFinance, syncCatalog, updateSupplier } from "@/lib/store/admin";
import { refreshSupplierBalance } from "@/lib/store/fulfil";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { "cache-control": "private, no-store" };
const supplierId = z.enum(["aphrogift", "dtone"]);

/** GET /api/admin/store/suppliers — Supplier Finance: balances (with their reading time), purchases, fundings, failures. */
export async function GET() {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  return NextResponse.json({ suppliers: await supplierFinance() }, { headers: NO_STORE });
}

const patchSchema = z
  .object({ id: supplierId, enabled: z.boolean().optional(), lowBalanceMinor: z.number().int().min(0).max(1e13).optional(), marginBps: z.number().int().min(0).max(10_000).optional(), markupCents: z.number().int().min(0).max(100_000).optional(), topupsEnabled: z.boolean().optional(), topupMarginBps: z.number().int().min(0).max(5_000).optional(), topupMarkupCents: z.number().int().min(0).max(10_000).optional(), clearPause: z.literal(true).optional() })
  .strict()
  .refine((v) => v.enabled !== undefined || v.lowBalanceMinor !== undefined || v.marginBps !== undefined || v.markupCents !== undefined || v.topupsEnabled !== undefined || v.topupMarginBps !== undefined || v.topupMarkupCents !== undefined || v.clearPause);

/** PATCH — switch a supplier on or off, set its low-balance alert or its margin, or clear a pause (after a top-up). */
export async function PATCH(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const { id, ...patch } = parsed.data;
  if (!(await updateSupplier(id, patch, gate.user.id))) return NextResponse.json({ error: "Couldn't save that." }, { status: 503 });
  return NextResponse.json({ ok: true });
}

const postSchema = z.object({ id: supplierId, action: z.enum(["sync_balance", "sync_catalog"]) }).strict();

/** POST — read the balance from the supplier API now, or pull its catalogue (new products arrive switched off). */
export async function POST(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  if (parsed.data.action === "sync_balance") {
    const b = await refreshSupplierBalance(parsed.data.id);
    return b ? NextResponse.json({ ok: true, balance: b }) : NextResponse.json({ error: "The supplier balance could not be read (no keys, or the supplier did not answer)." }, { status: 502 });
  }
  const r = await syncCatalog(parsed.data.id, gate.user.id);
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 502 });
}
