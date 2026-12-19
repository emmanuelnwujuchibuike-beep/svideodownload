/**
 * Frenz Coins on iPhone (owner Q1, 2026-12-19: in the iPhone app coins come from Apple only; App Store 3.1.1). Pure
 * rules for the Get Coins sheet: which App Store products are coin packs, what each gives, and when a StoreKit
 * transaction may be closed. The price is never ours to show: StoreKit's localized `displayPrice` is the only price.
 */
import type { AppleProductsView, AppleTxResult } from "@frenzsave/sdk";

export type CoinPack = { productId: string; coinCents: number };

/** The coin packs the server offers now, smallest first. None while Apple purchases are switched off. */
export function coinPacks(view: AppleProductsView | null): CoinPack[] {
  if (!view?.enabled) return [];
  return view.products
    .filter((p): p is AppleProductsView["products"][number] & { coinCents: number } => p.kind === "coin_pack" && typeof p.coinCents === "number" && p.coinCents > 0)
    .map((p) => ({ productId: p.productId, coinCents: p.coinCents }))
    .sort((a, b) => a.coinCents - b.coinCents);
}

/**
 * Close the StoreKit transaction only when the server says so — it was granted, or can never be. A transaction left
 * open comes back at the next launch and is sent again; the server grants each one once.
 */
export function mayFinish(r: AppleTxResult | undefined): boolean {
  return !!r?.finish;
}

/** What the member reads after a purchase. */
export function resultLine(r: AppleTxResult | undefined): { tone: "success" | "info" | "error"; text: string } {
  if (!r) return { tone: "info", text: "Your purchase is being confirmed. Your coins will appear in a moment." };
  if (r.ok && r.status === "granted") return { tone: "success", text: r.already ? "Those coins are already in your wallet." : "Your Frenz Coins are in your wallet." };
  if (r.ok) return { tone: "info", text: "This purchase was refunded or has ended." };
  return { tone: r.finish ? "error" : "info", text: r.error ?? "Apple couldn't confirm this purchase." };
}

/** What a coin pack is called: Apple coins pay inside the app only, and are never withdrawn (0362). */
export const APPLE_COINS_NOTE = "Coins bought on iPhone are for spending in Frenz: gifts, AI and the Store. They can't be withdrawn or converted to cash.";
