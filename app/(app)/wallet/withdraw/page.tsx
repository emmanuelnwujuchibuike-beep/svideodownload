import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { WalletLoadError } from "@/features/wallet/wallet-load-error";
import { WalletWithdraw } from "@/features/wallet/wallet-withdraw";
import { memberCoinWithdrawals } from "@/lib/coin/withdrawals";
import { walletPageData } from "@/lib/coin/wallet-page";
import { hasApprovedCryptoDeposit } from "@/lib/crypto/deposits";
import { cryptoWithdrawalOptions } from "@/lib/crypto/withdrawals";
import { getLandingSettings } from "@/lib/landing/settings";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Withdraw · Wallet", robots: { index: false, follow: false } };

/** /wallet/withdraw — Frenz Coin withdrawals (Part 5): the form when allowed, and the member's own requests either way. */
export default async function WalletWithdrawPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/wallet/withdraw");
  const [{ summary }, settings] = await Promise.all([walletPageData(user.id), getLandingSettings().catch(() => null)]);
  if (!summary) return <WalletLoadError title="Withdraw" />;
  const withdrawals = summary.enabled ? await memberCoinWithdrawals(user.id) : [];
  // 2026-11-03: the stablecoin networks the admin switched on for withdrawals (global; sent by hand)
  const cryptoRails = settings?.frenzCoin.crypto.withdrawals && (await hasApprovedCryptoDeposit(user.id)) ? cryptoWithdrawalOptions(settings.frenzCoin) : [];
  return <WalletWithdraw summary={summary} withdrawals={withdrawals} cryptoRails={cryptoRails} />;
}
