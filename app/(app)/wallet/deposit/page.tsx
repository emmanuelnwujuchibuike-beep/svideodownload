import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { WalletLoadError } from "@/features/wallet/wallet-load-error";
import { WalletDeposit } from "@/features/wallet/wallet-deposit";
import { coinDepositOptions } from "@/lib/coin/deposits";
import { walletPageData } from "@/lib/coin/wallet-page";
import { paymentCountry, paymentMarket } from "@/lib/payments/router";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Deposit · Wallet", robots: { index: false, follow: false } };

/** /wallet/deposit — Frenz Coin deposit (Part 5). The member's own summary decides what the screen offers; the API decides again. */
export default async function WalletDepositPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/wallet/deposit");
  // 0299: which providers this member may pick (Nigeria: Paystack first; elsewhere Flutterwave) — the edge's country, never
  // the browser's; display only, the deposit route decides again. A failed read just hides the choice.
  const h = await headers();
  const [{ summary }, providers] = await Promise.all([walletPageData(user.id), coinDepositOptions(paymentMarket(h), paymentCountry(h)).catch(() => [])]);
  if (!summary) return <WalletLoadError title="Deposit" />;
  return <WalletDeposit summary={summary} providers={providers} />;
}
