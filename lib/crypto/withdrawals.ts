import "server-only";

import type { FrenzCoinConfig } from "@/lib/coin/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveWithdrawal } from "@/lib/rewards/withdrawals";

import { cryptoRail, isValidCryptoAddress, normalizeTxHash, withdrawalRails, type CryptoChain } from "./rails";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  FRENZ COIN WITHDRAWALS TO A STABLECOIN ADDRESS — sent by hand (owner, 2026-11-03)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * No new money path: a crypto withdrawal is an ordinary coin withdrawal (`withdrawal_requests`, source coin) requested
 * through the SAME PIN-checked request_coin_withdrawal_with_pin (0283) — the fee, the limits, one open at a time, the
 * hold — with `payout_method = 'crypto'` and the coin, chain and the member's address in `payout_details`. The bank
 * payout rails refuse it (they pay only the Nigerian bank method). An administrator sends the net amount from Frenz's
 * own wallet, then records the transaction hash here: the existing resolve_withdrawal moves it to approved and completed,
 * which settles the hold, books the fee and tells the member (the in-app row is written by the database; the push by the
 * coin sweep). A rejection uses the existing withdrawal route and returns the coins.
 *
 * 1 FC = 1 USDT / USDC: the member receives the NET amount in the coin, no exchange rate.
 */

export const CRYPTO_PAYOUT_METHOD = "crypto";

export interface CryptoPayoutDetails {
  rail: string;
  asset: string;
  chain: string;
  networkName: string;
  address: string;
  /** shown wherever a bank name is shown (lists, receipts, the admin queue): "USDT · TRON (TRC20)" */
  bankName: string;
  /** the address again, so every existing "••last four" display shows its tail */
  accountNumber: string;
}

/** The rails a member may withdraw to now (display; the request re-checks). Empty when crypto withdrawals are off. */
export function cryptoWithdrawalOptions(c: FrenzCoinConfig): { id: string; label: string; asset: string; networkName: string; chain: CryptoChain }[] {
  if (!c.enabled || !c.withdrawals.enabled) return [];
  return withdrawalRails(c.crypto).map((r) => ({ id: r.id, label: r.label, asset: r.asset, networkName: r.networkName, chain: r.chain }));
}

/** The payout details for a member's request — only a rail the admin switched on, and an address valid on its chain. */
export function cryptoPayoutDetails(c: FrenzCoinConfig, railId: unknown, address: unknown): CryptoPayoutDetails | null {
  const rail = withdrawalRails(c.crypto).find((r) => r.id === railId);
  if (!rail || !isValidCryptoAddress(rail.chain, address)) return null;
  const a = (address as string).trim();
  return { rail: rail.id, asset: rail.asset, chain: rail.chain, networkName: rail.networkName, address: a, bankName: `${rail.asset} · ${rail.networkName}`, accountNumber: a };
}

type Fail = { ok: false; status: number; error: string };

/**
 * The admin sent it: record the transaction and complete the withdrawal (approved first when it isn't yet). The hash is
 * validated for the withdrawal's own chain. The route has already checked the role, a fresh password and the lock.
 */
export async function markCryptoWithdrawalSent(input: { id: string; adminId: string; txHash: unknown; note?: string | null }): Promise<{ ok: true; txHash: string } | Fail> {
  const db = createAdminClient();
  const { data } = await db.from("withdrawal_requests").select("id, source, status, payout_method, payout_details").eq("id", input.id).maybeSingle();
  const w = data as { id: string; source: string; status: string; payout_method: string; payout_details: Record<string, unknown> | null } | null;
  if (!w || w.source !== "coin") return { ok: false, status: 404, error: "No such coin withdrawal." };
  if (w.payout_method !== CRYPTO_PAYOUT_METHOD) return { ok: false, status: 409, error: "This withdrawal isn't to a crypto address." };
  const rail = cryptoRail(w.payout_details?.rail);
  if (!rail) return { ok: false, status: 409, error: "This withdrawal's network isn't recognised." };
  const tx = normalizeTxHash(rail.chain, input.txHash);
  if (!tx) return { ok: false, status: 400, error: `That isn't a ${rail.networkName} transaction hash.` };
  if (!["pending", "reviewing", "approved"].includes(w.status)) return { ok: false, status: 409, error: `It is already ${w.status}.` };
  // one transaction pays one withdrawal: the same hash recorded twice is an operator slip, refused before anything moves
  const { data: used } = await db.from("withdrawal_requests").select("id").eq("payout_reference", `${rail.chain}:${tx}`).neq("id", input.id).limit(1);
  if ((used ?? []).length) return { ok: false, status: 409, error: "That transaction is already recorded on another withdrawal." };
  if (w.status !== "approved") {
    const moved = await resolveWithdrawal({ id: input.id, status: "approved", adminId: input.adminId, note: "Approved for a crypto payout" });
    if (!moved.ok) return { ok: false, status: 409, error: "Couldn't approve it." };
  }
  const done = await resolveWithdrawal({ id: input.id, status: "completed", adminId: input.adminId, note: input.note?.trim() || `Sent on ${rail.networkName}`, payoutReference: `${rail.chain}:${tx}` });
  if (!done.ok) return { ok: false, status: 409, error: done.reason === "final" ? "This withdrawal is already finished." : "Couldn't mark it sent." };
  return { ok: true, txHash: tx };
}
