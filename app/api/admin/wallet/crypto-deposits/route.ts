import { NextResponse } from "next/server";
import { z } from "zod";

import { auditAdminAction, requireFinancialAdmin } from "@/lib/admin/financial-gate";
import { getAdminUser } from "@/lib/admin/guard";
import { listCryptoDeposits, reviewCryptoDeposit } from "@/lib/crypto/deposits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUSES = ["submitted", "awaiting_payment", "approved", "rejected", "expired", "all"] as const;

/** GET ?status= — Frenz Coin deposits in stablecoins (0319): waiting for a decision first by default, each with its explorer link. */
export async function GET(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const s = new URL(request.url).searchParams.get("status");
  const status = (STATUSES as readonly string[]).includes(s ?? "") ? (s as (typeof STATUSES)[number]) : "submitted";
  const out = await listCryptoDeposits({ status, limit: 100 });
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status });
  return NextResponse.json(out, { headers: { "Cache-Control": "private, no-store" } });
}

const schema = z
  .object({
    reference: z.string().regex(/^frenz_coin_dep_cx_[0-9a-f-]{36}$/),
    decision: z.enum(["approve", "reject"]),
    // the amount that actually arrived on-chain, in cents (1 USDT = 100); omitted = the amount requested
    creditedCents: z.number().int().positive().max(100_000_000).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

/**
 * POST — approve (credit through the normal deposit settle, on the deposit hold) or reject (with a reason the member is
 * told) a crypto deposit, after checking the transaction on the chain's explorer. SENSITIVE: a fresh password and the
 * dashboard lock (lib/admin/financial-gate.ts). The database decides once; a repeat is answered as a duplicate.
 */
export async function POST(request: Request) {
  const gate = await requireFinancialAdmin("crypto_deposit.review", null);
  if (!gate.ok) return gate.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Give the deposit reference and approve or reject." }, { status: 400 });
  const d = parsed.data;
  const out = await reviewCryptoDeposit({ reference: d.reference, adminId: gate.user.id, approve: d.decision === "approve", creditedCents: d.creditedCents ?? null, note: d.note ?? "" });
  await auditAdminAction(gate.user.id, out.ok ? `admin_crypto_deposit_${out.status}` : "admin_crypto_deposit_refused", "crypto_deposit.review", d.reference, out.ok ? { credited_cents: out.creditedCents, duplicate: out.duplicate } : { reason: out.reason });
  if (!out.ok) return NextResponse.json({ error: out.error, reason: out.reason }, { status: out.status });
  return NextResponse.json(out);
}
