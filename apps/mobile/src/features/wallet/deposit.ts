/** Adding Frenz Coins: what the member types (coins) → the US cents the Bachs checkout charges, and what each answer means. */
import type { CoinDepositCheck, CoinDepositRules } from "@frenzsave/sdk";

import { parseCoinAmount } from "./amount";

export type DepositAmount = { ok: true; amountCents: number } | { ok: false; reason: "empty" | "invalid" | "range" };

/** "12.5" coins at `centsPerCoin` → US cents, checked against the admin's min/max (the server checks again). */
export function depositAmount(text: string, centsPerCoin: number, rules: CoinDepositRules): DepositAmount {
  if (!text.trim()) return { ok: false, reason: "empty" };
  const minor = parseCoinAmount(text);
  if (minor === null) return { ok: false, reason: "invalid" };
  const amountCents = Math.round((minor * centsPerCoin) / 100);
  if (amountCents < rules.minCents || amountCents > rules.maxCents) return { ok: false, reason: "range" };
  return { ok: true, amountCents };
}

/** "₦1,500.00" from kobo. */
export function nairaText(kobo: number): string {
  const whole = Math.floor(kobo / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `₦${whole}.${String(kobo % 100).padStart(2, "0")}`;
}

/** "$12.50": the price in US dollars (Bachs charges naira in Nigeria at its rate). */
export const usdText = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** What the member is told after the checkout closes. Only "on_hold" means the coins were credited. */
export function depositResultText(check: CoinDepositCheck["status"], holdHours: number): { tone: "success" | "info" | "error"; text: string } {
  switch (check) {
    case "on_hold":
      return { tone: "success", text: holdHours > 0 ? `Payment received. Your coins are on hold for ${holdHours === 1 ? "1 hour" : `${holdHours} hours`}, then they're yours to spend.` : "Payment received. Your coins are in your wallet." };
    case "pending":
      return { tone: "info", text: "We haven't had confirmation from Bachs yet. If you paid, your coins will show up here on their own — don't pay again." };
    case "review":
      return { tone: "info", text: "Your payment is being checked. The coins are added once it's confirmed." };
    case "failed":
      return { tone: "error", text: "The payment didn't go through, so no coins were added." };
  }
}
