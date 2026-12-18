import "server-only";

import { resolveCheckoutRate } from "@/lib/ai/character-replace/fx-rate-server";
import { ensureBachsVirtualAccount, type BachsVirtualAccount } from "@/lib/bachs/client";
import { BACHS_SINGLE_DEPOSIT_LIMIT_KOBO, decideDepositMatch, nairaToUsdCents, walletNumbersIn, type VirtualAccountDeposit } from "@/lib/bachs/virtual-account";
import { coinBuyMinorPerUsd } from "@/lib/coin/config";
import { getLandingSettings } from "@/lib/landing/settings";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Bank transfers into the Frenz Bachs virtual account (0357) — the server side.
 *
 *   handleVirtualAccountDeposit   from the signed webhook: record once (by charge id), then credit the member it
 *                                 belongs to, or leave it for an admin with the reason. Never a guess.
 *   creditDepositByAdmin          an admin assigns a waiting deposit to a member (by wallet number).
 *   rejectDepositByAdmin          an admin marks it as not ours to credit (returned through Bachs support).
 *   frenzVirtualAccount           the number members are shown (stored, so no Bachs call per page view).
 *   refreshFrenzVirtualAccount    an admin asks Bachs for the number (creates it the first time; safe to repeat).
 *
 * The amount credited is the SETTLEMENT (after Bachs's 1 % fee, at most NGN 300) converted at the same naira rate the
 * naira checkouts charge at, rounded down. The rate used is kept on the deposit and its coin row.
 */

export type DepositOutcome = "credited" | "duplicate" | "review" | "error";

const db = () => createAdminClient();

/** The naira rate (kobo per US dollar) the checkouts use; null when none is known — then nothing is credited. */
/** The naira a bank-transfer top-up is credited at: the admin's fixed Frenz Coin buying rate when set, else the live rate. */
async function nairaRate(): Promise<number | null> {
  try {
    const settings = await getLandingSettings();
    const fixed = coinBuyMinorPerUsd(settings.frenzCoin);
    if (fixed) return fixed;
    const cr = settings.frenzAiCharacterReplace;
    const rate = await resolveCheckoutRate({ ...cr, recharge: { ...cr.recharge, checkoutCurrency: "NGN" } }, "USD");
    return rate && !("error" in rate) && Number.isSafeInteger(rate.minorPerUsd) && rate.minorPerUsd > 0 ? rate.minorPerUsd : null;
  } catch {
    return null;
  }
}

/** Members whose wallet number is one of these (wallet_accounts.account_number). */
async function usersForWalletNumbers(numbers: string[]): Promise<string[]> {
  if (!numbers.length) return [];
  const { data, error } = await db().from("wallet_accounts").select("user_id").in("account_number", numbers.slice(0, 5));
  if (error) throw new Error(`wallet_accounts read failed (${error.code})`);
  return [...new Set((data ?? []).map((r) => String((r as { user_id: string }).user_id)))];
}

async function knownSender(dep: { senderAccount: string | null; senderBankCode: string | null }): Promise<string | null> {
  if (!dep.senderAccount) return null;
  const { data, error } = await db().from("bank_transfer_payers").select("user_id").eq("bank_code", dep.senderBankCode ?? "").eq("account_number", dep.senderAccount).maybeSingle();
  if (error) throw new Error(`bank_transfer_payers read failed (${error.code})`);
  return (data as { user_id?: string } | null)?.user_id ?? null;
}

async function flag(chargeId: string, reason: string): Promise<void> {
  const { error } = await db().rpc("flag_bank_transfer_deposit", { p_charge_id: chargeId, p_status: "unmatched", p_reason: reason, p_admin: null });
  if (error) throw new Error(`flag failed (${error.code})`);
}

/** The cents a deposit is worth now, or the reason it can't be credited automatically. */
async function priceDeposit(row: { amountMinor: number; settlementMinor: number | null; currency: string }): Promise<{ ok: true; cents: number; fx: number } | { ok: false; reason: string }> {
  if (row.currency !== "NGN") return { ok: false, reason: `Paid in ${row.currency}, not naira.` };
  const fx = await nairaRate();
  if (!fx) return { ok: false, reason: "No naira rate is set, so it can't be converted yet." };
  const cents = nairaToUsdCents(row.settlementMinor ?? row.amountMinor, fx);
  if (!cents) return { ok: false, reason: "Too small to convert to a whole cent." };
  return { ok: true, cents, fx };
}

async function credit(chargeId: string, userId: string, cents: number, fx: number, method: "known_sender" | "narration" | "admin", holdHours: number, admin: string | null, note: string | null) {
  const { data, error } = await db().rpc("credit_bank_transfer_deposit", { p_charge_id: chargeId, p_user: userId, p_amount_cents: cents, p_fx: fx, p_method: method, p_hold_hours: holdHours, p_admin: admin, p_note: note });
  if (error) throw new Error(`credit failed (${error.code})`);
  return data as { ok?: boolean; duplicate?: boolean; reason?: string; amount?: number } | null;
}

export async function handleVirtualAccountDeposit(eventId: string | null, dep: VirtualAccountDeposit): Promise<DepositOutcome> {
  const recorded = await db().rpc("record_bank_transfer_deposit", {
    p: {
      charge_id: dep.chargeId,
      event_id: eventId,
      amount_minor: dep.amountMinor,
      currency: dep.currency,
      settlement_minor: dep.settlementMinor,
      fee_minor: dep.feeMinor,
      sender_name: dep.senderName,
      sender_bank: dep.senderBank,
      sender_bank_code: dep.senderBankCode,
      sender_account: dep.senderAccount,
      narration: dep.narration,
      session_id: dep.sessionId,
      va_account_number: dep.vaAccountNumber,
    },
  });
  if (recorded.error) throw new Error(`record failed (${recorded.error.code})`);
  const state = recorded.data as { ok?: boolean; status?: string } | null;
  if (!state?.ok) return "error";
  if (state.status === "credited") return "duplicate";
  if (state.status === "rejected") return "review";

  const coin = (await getLandingSettings()).frenzCoin;
  if (!coin.enabled || !coin.deposits.enabled) return flag(dep.chargeId, "Frenz Coin deposits are switched off.").then(() => "review");
  if (dep.amountMinor > BACHS_SINGLE_DEPOSIT_LIMIT_KOBO) return flag(dep.chargeId, "Over Bachs's single-deposit limit: Bachs may hold it for review. Check it reached the Bachs balance first.").then(() => "review");

  const match = decideDepositMatch({ knownSender: await knownSender(dep), narrationUsers: await usersForWalletNumbers(walletNumbersIn(dep.narration)) });
  if (match.kind === "review") return flag(dep.chargeId, match.reason).then(() => "review");

  const price = await priceDeposit(dep);
  if (!price.ok) return flag(dep.chargeId, price.reason).then(() => "review");
  if (price.cents > coin.deposits.maxCents) return flag(dep.chargeId, "Over the Frenz Coin deposit maximum.").then(() => "review");

  const out = await credit(dep.chargeId, match.userId, price.cents, price.fx, match.method, coin.deposits.holdHours, null, null);
  if (out?.ok) return out.duplicate ? "duplicate" : "credited";
  return "error";
}

export type AdminDepositResult = { ok: true; amountCents: number } | { ok: false; status: number; error: string };

/** An admin credits a waiting (or rejected) deposit to the member with this wallet number, at today's rate. */
export async function creditDepositByAdmin(input: { chargeId: string; walletNumber: string; adminId: string; note: string }): Promise<AdminDepositResult> {
  if (!/^[1-9]\d{9}$/.test(input.walletNumber)) return { ok: false, status: 400, error: "Enter the member's 10-digit wallet number." };
  if (input.note.trim().length < 5) return { ok: false, status: 400, error: "Say why (at least 5 characters)." };
  const { data: row, error } = await db().from("bank_transfer_deposits").select("charge_id, amount_minor, settlement_minor, currency, status").eq("charge_id", input.chargeId).maybeSingle();
  if (error) return { ok: false, status: 503, error: "Couldn't read that deposit." };
  const d = row as { charge_id: string; amount_minor: number; settlement_minor: number | null; currency: string; status: string } | null;
  if (!d) return { ok: false, status: 404, error: "No deposit has that id." };
  if (d.status === "credited") return { ok: false, status: 409, error: "That deposit is already credited." };
  const [userId] = await usersForWalletNumbers([input.walletNumber]);
  if (!userId) return { ok: false, status: 404, error: "No member has that wallet number." };
  const price = await priceDeposit({ amountMinor: Number(d.amount_minor), settlementMinor: d.settlement_minor === null ? null : Number(d.settlement_minor), currency: d.currency });
  if (!price.ok) return { ok: false, status: 409, error: price.reason };
  const coin = (await getLandingSettings()).frenzCoin;
  const out = await credit(d.charge_id, userId, price.cents, price.fx, "admin", coin.deposits.holdHours, input.adminId, input.note.trim());
  if (!out?.ok) return { ok: false, status: 409, error: out?.reason === "rejected" ? "That deposit was rejected." : "Couldn't credit it." };
  return { ok: true, amountCents: Number(out.amount ?? price.cents) };
}

export async function rejectDepositByAdmin(input: { chargeId: string; adminId: string; note: string }): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (input.note.trim().length < 5) return { ok: false, status: 400, error: "Say why (at least 5 characters)." };
  const { data, error } = await db().rpc("flag_bank_transfer_deposit", { p_charge_id: input.chargeId, p_status: "rejected", p_reason: input.note.trim(), p_admin: input.adminId });
  if (error) return { ok: false, status: 503, error: "Couldn't update it." };
  const r = data as { ok?: boolean; reason?: string } | null;
  if (!r?.ok) return { ok: false, status: r?.reason === "not_found" ? 404 : 409, error: r?.reason === "credited" ? "That deposit is already credited." : "Couldn't update it." };
  return { ok: true };
}

export interface FrenzVirtualAccount {
  accountNumber: string;
  accountName: string;
  bankName: string;
}

/** The number members are shown, from our table. Null until an admin has fetched it from Bachs. */
export async function frenzVirtualAccount(): Promise<FrenzVirtualAccount | null> {
  const { data, error } = await db().from("bachs_virtual_accounts").select("account_number, account_name, bank_name, status").eq("currency", "NGN").maybeSingle();
  if (error || !data) return null;
  const r = data as { account_number: string; account_name: string; bank_name: string; status: string };
  return r.status === "active" ? { accountNumber: r.account_number, accountName: r.account_name, bankName: r.bank_name } : null;
}

/** Ask Bachs for the number (creates it the first time) and keep it. */
export async function refreshFrenzVirtualAccount(): Promise<BachsVirtualAccount> {
  const va = await ensureBachsVirtualAccount();
  const { error } = await db()
    .from("bachs_virtual_accounts")
    .upsert({ currency: "NGN", va_id: va.id, account_number: va.accountNumber, account_name: va.accountName, bank_name: va.bankName, bank_code: va.bankCode, status: va.status || "active", updated_at: new Date().toISOString() }, { onConflict: "currency" });
  if (error) throw new Error(`virtual account not stored (${error.code})`);
  return va;
}

/** The naira rate members see on the bank-transfer page, so they know what a transfer is worth before they send it. */
export async function bankTransferRate(): Promise<number | null> {
  return nairaRate();
}
