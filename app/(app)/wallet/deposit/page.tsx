import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { WalletLoadError } from "@/features/wallet/wallet-load-error";
import { WalletDeposit } from "@/features/wallet/wallet-deposit";
import { coinDepositCardAvailable } from "@/lib/coin/deposits";
import { cryptoDepositOptions, myCryptoDeposit } from "@/lib/crypto/deposits";
import { getLandingSettings } from "@/lib/landing/settings";
import { walletPageData } from "@/lib/coin/wallet-page";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Deposit · Wallet", robots: { index: false, follow: false } };

/** /wallet/deposit — Frenz Coin deposit (Part 5). The member's own summary decides what the screen offers; the API decides again. */
export default async function WalletDepositPage({ searchParams }: { searchParams: Promise<{ method?: string; amount?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/wallet/deposit");
  // 2026-12-11: the member picks Africa (Korapay) or the rest of the world (crypto) on the screen; the deposit route checks
  // the Africa pick against the device's own location. 0319: the stablecoin networks the admin switched on, and the
  // member's own open crypto deposit
  const [{ summary }, settings, cryptoDeposit] = await Promise.all([
    walletPageData(user.id),
    getLandingSettings().catch(() => null),
    myCryptoDeposit(user.id).catch(() => null),
  ]);
  if (!summary) return <WalletLoadError title="Deposit" />;
  const cryptoRails = settings ? cryptoDepositOptions(settings.frenzCoin) : [];
  // the admin's Korapay switch (Admin → Frenz Coin → Deposit methods) decides as much as the key does
  const korapay = settings ? coinDepositCardAvailable(settings.frenzCoin) : false;
  // ?method=crypto&amount= — Subscribe's "Crypto" choice (owner, 2026-11-05) lands with crypto picked and the price filled in
  const q = await searchParams;
  const initialPick = q.method === "crypto" && cryptoRails.length ? "crypto" : null;
  const initialAmount = typeof q.amount === "string" && /^\d{1,6}(\.\d{1,2})?$/.test(q.amount) ? q.amount : null;
  return <WalletDeposit summary={summary} korapay={korapay} cryptoRails={cryptoRails} cryptoDeposit={cryptoDeposit} initialPick={initialPick} initialAmount={initialAmount} />;
}
