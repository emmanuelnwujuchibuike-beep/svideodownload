"use client";

import { useEffect, useState } from "react";

import type { TopupProviderId } from "@/lib/ai/credits/wallet-config";
import { rememberDeviceZone } from "@/lib/geo/remember-device-zone";
import type { ProTrialOffer } from "@/lib/trial/pro-trial";

/**
 * The payment options a sheet reads once when it opens (`/api/payments/options`): the wallet prices of the plans and
 * the trial offer. The "Pay with Paystack / Flutterwave" picker that lived here was removed on 2026-12-11 (owner: every
 * paid button opens the region page instead — features/payments/region-gate.tsx). The file keeps its name so the
 * imports that read these options did not move.
 */
export type PaymentProvider = TopupProviderId;
export interface PaymentOptionsView {
  walletTopup: PaymentProvider[];
  plans: Record<"ai_pro" | "ai_max", PaymentProvider[]>;
  /**
   * Nigeria only (2026-10-24): the two plan buttons and what each charges — "renew" (card, monthly subscription) and
   * "once" (one month in naira: bank transfer, USSD, card). null outside Nigeria. lib/payments/ng-plan-billing.ts.
   */
  ngBilling?: Record<"ai_pro" | "ai_max" | "pro" | "business", NgPlanButtons> | null;
  /** the edge's market ("NG" | "other") — the naira-only Paystack link shows in Nigeria alone */
  market?: "NG" | "other";
  /** 0321: each plan's price from the Frenz Coin wallet, in US cents (null = not offered from the wallet) */
  walletPlans?: { enabled: boolean; ai: Record<"ai_pro" | "ai_max", number | null>; site: Record<"pro" | "business", number | null> } | null;
  /**
   * The Pro free trial THIS member's payment route can really run (Phase 2 UI; the Phase 4 engine fills it from
   * lib/trial/pro-trial-source.ts getProTrialOffer). Absent / null = no trial: the checkout shows exactly as before.
   */
  proTrial?: ProTrialOffer | null;
}
export interface NgPlanButtons {
  renew: { currency: string; amountMinor: number } | null;
  once: { currency: string; amountMinor: number } | null;
  /** Pro / Business: the 3-month bundle, paid once in naira (2026-10-24) */
  quarter?: { currency: string; amountMinor: number } | null;
}

/** One read per sheet opening; null until it answers (or if it cannot — then no picker, the server routes). */
export function usePaymentOptions(open: boolean): PaymentOptionsView | null {
  const [options, setOptions] = useState<PaymentOptionsView | null>(null);
  useEffect(() => {
    if (!open || options) return;
    let live = true;
    rememberDeviceZone();
    fetch("/api/payments/options", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<PaymentOptionsView>) : null))
      .then((o) => {
        if (live && o) setOptions(o);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open, options]);
  return options;
}
