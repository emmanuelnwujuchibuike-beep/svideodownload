import { NextResponse } from "next/server";
import { z } from "zod";

import { auditAdminAction, requireFinancialAdmin } from "@/lib/admin/financial-gate";
import { getAdminUser } from "@/lib/admin/guard";
import { bachsFailureIsDefinite } from "@/lib/bachs/client";
import { creditDepositByAdmin, frenzVirtualAccount, refreshFrenzVirtualAccount, rejectDepositByAdmin } from "@/lib/bachs/virtual-account-server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Admin → Frenz Coin → Bank transfers (0357): the Frenz Bachs virtual account and every transfer into it.
 *
 *   GET  ?status=unmatched|credited|rejected|all   the number, and the transfers (newest first, 100 at most)
 *   POST { action: "credit", chargeId, walletNumber, note }   credit a waiting transfer to that member, at today's rate
 *   POST { action: "reject", chargeId, note }                  not ours to credit (returned through Bachs support)
 *   POST { action: "account" }                                 ask Bachs for the number (creates it the first time)
 *
 * The POST needs the password re-entered in the last ten minutes (requireFinancialAdmin). Every action is audited: the
 * database writes the credit and rejection lines, this route writes the refusals and the account fetch.
 */
export async function GET(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const status = new URL(request.url).searchParams.get("status") ?? "unmatched";
  const db = createAdminClient();
  let q = db
    .from("bank_transfer_deposits")
    .select("charge_id, amount_minor, currency, settlement_minor, fee_minor, sender_name, sender_bank, sender_account, narration, session_id, received_at, status, review_reason, user_id, match_method, amount_cents, fx_minor_per_usd, resolved_at, note")
    .order("received_at", { ascending: false })
    .limit(100);
  if (status !== "all") q = q.eq("status", ["unmatched", "credited", "rejected"].includes(status) ? status : "unmatched");
  const [account, deposits, waiting] = await Promise.all([frenzVirtualAccount(), q, db.from("bank_transfer_deposits").select("charge_id", { count: "exact", head: true }).eq("status", "unmatched")]);
  if (deposits.error) return NextResponse.json({ error: "Couldn't load the transfers." }, { status: 503 });
  return NextResponse.json({ account, waiting: waiting.count ?? 0, deposits: deposits.data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("credit"), chargeId: z.string().min(3).max(80), walletNumber: z.string().regex(/^[1-9][0-9]{9}$/), note: z.string().trim().min(5).max(300) }).strict(),
  z.object({ action: z.literal("reject"), chargeId: z.string().min(3).max(80), note: z.string().trim().min(5).max(300) }).strict(),
  z.object({ action: z.literal("account") }).strict(),
]);

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Give the transfer, the member's 10-digit wallet number and a reason (at least 5 characters)." }, { status: 400 });
  const body = parsed.data;
  const gate = await requireFinancialAdmin(`bank_transfer.${body.action}`, body.action === "account" ? null : body.chargeId);
  if (!gate.ok) return gate.response;

  if (body.action === "account") {
    try {
      const va = await refreshFrenzVirtualAccount();
      await auditAdminAction(gate.user.id, "bachs_virtual_account_fetched", "bank_transfer.account", va.id, { bank: va.bankName });
      return NextResponse.json({ ok: true, account: { accountNumber: va.accountNumber, accountName: va.accountName, bankName: va.bankName } });
    } catch (e) {
      // 403 before the capability is on (docs), or the key lacks virtual_accounts:write
      const message = e instanceof Error ? e.message.slice(0, 200) : "unknown";
      await auditAdminAction(gate.user.id, "bachs_virtual_account_refused", "bank_transfer.account", null, { message });
      return NextResponse.json({ error: bachsFailureIsDefinite(e) ? `Bachs refused: ${message}. The virtual accounts capability must be on and the API key needs virtual_accounts:write.` : "Bachs didn't answer. Try again in a minute." }, { status: 502 });
    }
  }

  const out = body.action === "credit" ? await creditDepositByAdmin({ chargeId: body.chargeId, walletNumber: body.walletNumber, adminId: gate.user.id, note: body.note }) : await rejectDepositByAdmin({ chargeId: body.chargeId, adminId: gate.user.id, note: body.note });
  if (!out.ok) {
    await auditAdminAction(gate.user.id, `bank_transfer_${body.action}_refused`, `bank_transfer.${body.action}`, body.chargeId, { error: out.error });
    return NextResponse.json({ error: out.error }, { status: out.status });
  }
  return NextResponse.json(out);
}
