/**
 * Bank transfers into the Frenz Bachs virtual account (0357) — the pure parts: reading a deposit out of a signed
 * collection.succeeded, finding wallet numbers in the narration, deciding the match and converting naira to US cents.
 * No I/O here, so every rule is tested directly (virtual-account.test.ts). The server side is virtual-account-server.ts.
 *
 * From docs.bachs.io (guides/virtual-accounts/overview, read 2026-12-18):
 *   a deposit is collection.succeeded with data.checkout_id null and
 *   data.payment_method_details.bank_transfer.virtual_account.type "permanent". Amounts are decimal strings
 *   ("250000.00"), settlement_amount is after Bachs's fee (1 %, at most NGN 300). Every sender field may be null.
 *   Deduplicate on the event id. A deposit cannot be refunded through the API.
 */

import { bachsMinor } from "./amounts";

export interface VirtualAccountDeposit {
  chargeId: string;
  amountMinor: number;
  currency: string;
  settlementMinor: number | null;
  feeMinor: number | null;
  senderName: string | null;
  senderBank: string | null;
  senderBankCode: string | null;
  senderAccount: string | null;
  narration: string | null;
  sessionId: string | null;
  vaAccountNumber: string | null;
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** The deposit in a collection.succeeded's data, or null when it is a checkout payment (or not readable exactly). */
export function parseVirtualAccountDeposit(data: Record<string, unknown>): VirtualAccountDeposit | null {
  if (data.checkout_id !== null && data.checkout_id !== undefined) return null;
  const transfer = obj(obj(data.payment_method_details)?.bank_transfer);
  const va = obj(transfer?.virtual_account);
  if (!transfer || !va || va.type !== "permanent") return null;
  const status = typeof data.status === "string" ? data.status.toUpperCase() : "";
  if (status !== "SUCCEEDED") return null;
  const chargeId = str(data.charge_id, 80);
  const amountMinor = bachsMinor(data.amount);
  const currency = str(data.currency, 3)?.toUpperCase() ?? null;
  if (!chargeId || amountMinor === null || amountMinor <= 0 || !currency) return null;
  const settlement = data.settlement_amount === null || data.settlement_amount === undefined ? null : bachsMinor(data.settlement_amount);
  const settlementCurrency = str(data.settlement_currency, 3)?.toUpperCase() ?? currency;
  const fee = data.processing_fee === null || data.processing_fee === undefined ? null : bachsMinor(data.processing_fee);
  const account = str(transfer.sender_account_number, 20);
  return {
    chargeId,
    amountMinor,
    currency,
    // only a settlement in the same currency, no larger than what was paid, counts
    settlementMinor: settlement !== null && settlementCurrency === currency && settlement > 0 && settlement <= amountMinor ? settlement : null,
    feeMinor: fee,
    senderName: str(transfer.sender_name, 120),
    senderBank: str(transfer.sender_bank, 120),
    senderBankCode: str(transfer.sender_bank_code, 20),
    senderAccount: account && /^\d{6,20}$/.test(account) ? account : null,
    narration: str(transfer.narration, 200),
    sessionId: str(transfer.session_id, 80),
    vaAccountNumber: str(va.account_number, 20),
  };
}

/**
 * The 10-digit wallet numbers written in a narration ("FRENZ 1234 567 890", "1234-567-890"): digits joined across
 * single spaces and dashes, then every run of exactly ten digits that starts 1-9 (ensure_wallet_number's shape).
 */
export function walletNumbersIn(narration: string | null): string[] {
  if (!narration) return [];
  const joined = narration.replace(/(?<=\d)[\s-](?=\d)/g, "");
  const found = joined.match(/(?<!\d)[1-9]\d{9}(?!\d)/g) ?? [];
  return [...new Set(found)];
}

export type DepositMatch = { kind: "match"; userId: string; method: "known_sender" | "narration" } | { kind: "review"; reason: string };

/**
 * Who a deposit belongs to. A known sending account first (docs: "almost certainly theirs"), then exactly one member's
 * wallet number in the narration. A narration naming a DIFFERENT member than the known account, several members, or
 * nobody goes to a person. Never a guess on the amount.
 */
export function decideDepositMatch(input: { knownSender: string | null; narrationUsers: string[] }): DepositMatch {
  const named = [...new Set(input.narrationUsers)];
  if (input.knownSender) {
    if (named.length > 0 && !(named.length === 1 && named[0] === input.knownSender)) return { kind: "review", reason: "The narration names a different member than the account this transfer came from." };
    return { kind: "match", userId: input.knownSender, method: "known_sender" };
  }
  if (named.length === 1 && named[0]) return { kind: "match", userId: named[0], method: "narration" };
  if (named.length > 1) return { kind: "review", reason: "The narration names more than one wallet number." };
  return { kind: "review", reason: "No wallet number in the narration and the sending account isn't known yet." };
}

/** Naira kobo → US cents at `minorPerUsd` kobo per dollar, rounded DOWN, in integers (never a float). */
export function nairaToUsdCents(kobo: number, minorPerUsd: number): number | null {
  if (!Number.isSafeInteger(kobo) || kobo <= 0 || !Number.isSafeInteger(minorPerUsd) || minorPerUsd <= 0) return null;
  const cents = (BigInt(kobo) * 100n) / BigInt(minorPerUsd);
  return cents > 0n && cents <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(cents) : null;
}

/** Bachs's own review threshold for one deposit (docs: NGN 5,000,000 by default) — above it, a person checks first. */
export const BACHS_SINGLE_DEPOSIT_LIMIT_KOBO = 5_000_000_00;
