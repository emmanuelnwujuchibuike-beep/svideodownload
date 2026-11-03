import { NextResponse } from "next/server";
import { z } from "zod";

import { auditAdminAction, requireFinancialAdmin } from "@/lib/admin/financial-gate";
import { markCryptoWithdrawalSent } from "@/lib/crypto/withdrawals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ id: z.string().regex(/^[0-9a-f-]{36}$/i), txHash: z.string().trim().max(200), note: z.string().trim().max(500).optional() }).strict();

/**
 * POST — a crypto coin withdrawal was SENT by hand: record the transaction (validated for the withdrawal's chain; one
 * transaction per withdrawal) and complete it through resolve_withdrawal (settles the hold, books the fee, tells the
 * member). SENSITIVE: a fresh password and the dashboard lock. Rejecting uses POST /api/admin/rewards/withdrawals/[id].
 */
export async function POST(request: Request) {
  const gate = await requireFinancialAdmin("crypto_withdrawal.sent", null);
  if (!gate.ok) return gate.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Give the withdrawal and the transaction hash." }, { status: 400 });
  const out = await markCryptoWithdrawalSent({ id: parsed.data.id, adminId: gate.user.id, txHash: parsed.data.txHash, note: parsed.data.note ?? null });
  await auditAdminAction(gate.user.id, out.ok ? "admin_crypto_withdrawal_sent" : "admin_crypto_withdrawal_refused", "crypto_withdrawal.sent", parsed.data.id, out.ok ? { tx: out.txHash } : { error: out.error });
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status });
  return NextResponse.json(out);
}
