"use client";

import { useCallback, useState, type ReactNode } from "react";

import { postForCheckoutUrl, postWalletPay, usePaymentRegion } from "@/features/payments/use-payment-region";

export type SubscribeState = "idle" | "busy" | { error: string };

/**
 * The Subscribe button's one path to a purchase — shared by the locked card in the Exclusive feed and its blurred Reels
 * viewer, so both start the same purchase. The price is recomputed on the server.
 *
 * 🔴 Subscribe opens the REGION page first (owner 2026-12-11, replacing the 2026-11-05 Paystack / Flutterwave / crypto
 * choice): Africa → Korapay (POST /api/sub/checkout with region africa — the server checks the pick against the
 * device's own location), the rest of the world → paid from the Frenz Coin wallet (POST /api/sub/wallet-pay, funded
 * with crypto). The caller renders `sheet`.
 */
export function useSubscribeCheckout(): { state: SubscribeState; subscribe: (creatorId: string, totalCents?: number) => void; sheet: ReactNode } {
  const [state, setState] = useState<SubscribeState>("idle");
  const region = usePaymentRegion();

  const subscribe = useCallback(
    (creatorId: string, totalCents?: number) => {
      setState("idle");
      region.open({
        title: "Subscribe",
        priceUsdCents: totalCents && totalCents > 0 ? totalCents : null,
        africa: () => postForCheckoutUrl("/api/sub/checkout", { creatorId, returnPath: "/exclusive" }),
        world: () => postWalletPay("/api/sub/wallet-pay", { creatorId, autoRenew: true }, "You're subscribed."),
        onWorldPaid: () => window.location.reload(),
      });
    },
    [region],
  );

  return { state, subscribe, sheet: region.gate };
}
