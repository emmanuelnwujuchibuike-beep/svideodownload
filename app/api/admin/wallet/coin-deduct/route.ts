import { NextResponse } from "next/server";
import { z } from "zod";

import { auditAdminAction, requireFinancialAdmin } from "@/lib/admin/financial-gate";
import { getAdminUser } from "@/lib/admin/guard";
import { deductCoinWallet } from "@/lib/admin/lock";
import { COIN_DEDUCTION_CATEGORIES } from "@/lib/coin/admin-deductions";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Manual Frenz Coin deduction (0324, owner 2026-11-06: "deduct for fraud, plan usage or any reason"), the twin of
 * /api/admin/wallet/coin-fund, with the same four locks: an UNLOCKED dashboard, the account password re-entered in the
 * last ten minutes (requireFinancialAdmin), a fresh admin PIN for THIS deduction, and the database's own door
 * (admin_deduct_coin_wallet: the session, the PIN, caps, once per key). Only available coins can be taken.
 *
 *   GET  ?account=<10-digit wallet number>   whose it is and what it holds, and the recent deductions
 *   POST { accountNumber, amountCents, category, reason, pin, idempotencyKey }
 */
export async function GET(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const account = new URL(request.url).searchParams.get("account") ?? "";
  const db = createAdminClient();
  const recent = await db.from("admin_coin_deductions").select("id, user_id, amount_cents, category, reason, created_at, admin_id").order("created_at", { ascending: false }).limit(20);
  let recipient: { name: string; handle: string | null; balanceCents: number; availableCents: number } | null = null;
  if (/^[0-9]{10}$/.test(account)) {
    const { data: acct } = await db.from("wallet_accounts").select("user_id").eq("account_number", account).maybeSingle();
    if (acct?.user_id) {
      const [{ data: p }, { data: bal }] = await Promise.all([
        db.from("profiles").select("display_name, handle").eq("id", acct.user_id).maybeSingle(),
        db.from("ai_product_balances").select("balance_cents, pending_cents").eq("user_id", acct.user_id).eq("product", "frenz_coin").maybeSingle(),
      ]);
      const balance = Number(bal?.balance_cents ?? 0);
      recipient = { name: (p?.display_name as string | null) || (p?.handle ? `@${p.handle}` : "Member"), handle: (p?.handle as string | null) ?? null, balanceCents: balance, availableCents: Math.max(0, balance - Number(bal?.pending_cents ?? 0)) };
    }
  }
  return NextResponse.json({ recipient, recent: recent.data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}

const schema = z
  .object({
    accountNumber: z.string().regex(/^[0-9]{10}$/),
    amountCents: z.number().int().positive().max(100_000),
    category: z.enum(COIN_DEDUCTION_CATEGORIES),
    reason: z.string().trim().min(5).max(200),
    pin: z.string().regex(/^[0-9]{6}$/),
    idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
  })
  .strict();

export async function POST(request: Request) {
  const gate = await requireFinancialAdmin("coin_wallet.deduct", null);
  if (!gate.ok) return gate.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Give the 10-digit wallet number, an amount up to $1,000, a category, a reason, and your PIN." }, { status: 400 });
  const { accountNumber, amountCents, category, reason, pin, idempotencyKey } = parsed.data;
  const out = await deductCoinWallet(gate.user.id, { pin, accountNumber, amountCents, category, reason, reference: idempotencyKey });
  // the database writes its own audit row on success; the refusals are recorded here (never the PIN)
  if (!out.ok) await auditAdminAction(gate.user.id, "admin_coin_deduction_refused", "coin_wallet.deduct", accountNumber, { reason: out.reason, amount_cents: amountCents, category });
  if (out.ok) return NextResponse.json(out);
  return NextResponse.json({ error: out.error, reason: out.reason }, { status: out.status });
}
