import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { StoreScreen } from "@/features/store/store-screen";
import { WalletLoadError } from "@/features/wallet/wallet-load-error";
import { walletPageData } from "@/lib/coin/wallet-page";
import { listStoreProducts, memberOrders } from "@/lib/store/orders";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Digital codes · Wallet", robots: { index: false, follow: false } };

/** /wallet/store — gift cards and digital subscriptions bought from the Frenz Coin wallet (0351, owner 2026-12-14). */
export default async function StorePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/wallet/store");
  const [{ summary }, products, orders] = await Promise.all([walletPageData(user.id), listStoreProducts(), memberOrders(user.id, 20)]);
  if (!summary || !products) return <WalletLoadError title="Digital codes" />;
  return <StoreScreen products={products} orders={orders ?? []} availableCents={summary.availableCents} walletEnabled={summary.enabled} />;
}
