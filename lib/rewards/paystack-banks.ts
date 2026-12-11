import "server-only";

import { listKorapayBanks, resolveKorapayAccount } from "@/lib/korapay/client";
import { korapayEnabled } from "@/lib/korapay/config";
import { paystackRequest } from "@/lib/paystack/paystack";

/**
 * Bank lookups for withdrawals: the Nigerian bank list and the account-name check.
 *
 * 2026-12-11: withdrawals are paid by KORAPAY (lib/rewards/korapay-payouts.ts), so the list and the name check come from
 * Korapay — the bank codes a member picks are the ones Korapay pays into. Until KORAPAY_SECRET_KEY is set (or if Korapay
 * cannot answer) they fall back to Paystack's lookups: a lookup moves no money, and the payout re-checks the holder with
 * Korapay before anything is sent.
 */

export interface Bank {
  name: string;
  code: string;
}

let bankCache: { at: number; banks: Bank[] } | null = null;

/** Nigerian banks the payout rail can pay into. Cached for a day: the list changes rarely. */
export async function listBanks(): Promise<Bank[]> {
  if (bankCache && Date.now() - bankCache.at < 86_400_000) return bankCache.banks;
  if (korapayEnabled()) {
    try {
      const banks = (await listKorapayBanks("NG")).sort((a, b) => a.name.localeCompare(b.name));
      if (banks.length) {
        bankCache = { at: Date.now(), banks };
        return banks;
      }
    } catch {
      /* Paystack's list below */
    }
  }
  const r = await paystackRequest<{ data: { name: string; code: string; active?: boolean; is_deleted?: boolean }[] }>("/bank?country=nigeria&currency=NGN&perPage=200");
  const banks = (r.data ?? []).filter((b) => b.active !== false && !b.is_deleted).map((b) => ({ name: b.name, code: b.code }));
  bankCache = { at: Date.now(), banks };
  return banks;
}

/** The account holder's name, from Korapay (Paystack before the key is set), or null if the number and bank don't match an account. */
export async function resolveAccount(accountNumber: string, bankCode: string): Promise<string | null> {
  if (!/^\d{10}$/.test(accountNumber) || !/^[0-9A-Za-z]{2,10}$/.test(bankCode)) return null;
  if (korapayEnabled()) {
    try {
      return await resolveKorapayAccount({ bankCode, accountNumber, country: "NG" });
    } catch {
      return null;
    }
  }
  try {
    const r = await paystackRequest<{ data: { account_name: string } }>(`/bank/resolve?account_number=${accountNumber}&bank_code=${encodeURIComponent(bankCode)}`);
    return r.data?.account_name?.trim() || null;
  } catch {
    return null;
  }
}

/** Kobo for a USD amount at a NGN-per-USD rate, rounded down. */
export function koboFor(usdCents: number, ngnPerUsd: number): number {
  return Math.max(0, Math.floor(usdCents * ngnPerUsd));
}
