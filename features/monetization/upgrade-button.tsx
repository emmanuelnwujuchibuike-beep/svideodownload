"use client";

import { useEffect, useState, type ComponentType, type ReactElement } from "react";

import { useUser } from "@/features/auth/use-user";
import { usePaymentOptions } from "@/features/ai/wallet/payment-provider-picker";
import { postForCheckoutUrl, postWalletPay, usePaymentRegion } from "@/features/payments/use-payment-region";
import type { ProTrialOffer } from "@/lib/trial/pro-trial";

import { useTrialOffer } from "./use-trial-offer";

/*
  The Pro free trial (Phase 2, 2026-11-30): drawn only when the server's payment options carry a trial offer for THIS
  member's route (PaymentOptionsView.proTrial — none until the Phase 4 engine). Fetched with a plain import() AFTER that
  answer, never next/dynamic: a dynamic() component counts as first paint, and lib/perf/critical-css.ts would inline the
  trial's CSS into the landing page (measured 2026-11-30: +940 bytes) for a button that can never draw at first paint.
*/
type TrialRow = ComponentType<{ offer: ProTrialOffer; children: ReactElement<{ className?: string }> }>;

/**
 * Starts a subscription upgrade. Anyone can click it (signed in or not):
 * - not signed in → straight to sign-up (with a return to /pricing), no waiting
 *   on a billing call first;
 * - signed in → the region page (owner 2026-12-11): Africa pays one month on Korapay (it never renews), the rest of
 *   the world pays from the Frenz Coin wallet (funded with crypto) and renews from it.
 */
export function UpgradeButton({
  plan,
  className,
  children,
}: {
  plan: "pro" | "business";
  className?: string;
  children: React.ReactNode;
}) {
  const { user, enabled } = useUser();
  // the wallet price and the trial offer: read only for a signed-in member (one request, when the button mounts)
  const options = usePaymentOptions(!!user);
  const region = usePaymentRegion();
  /*
    The trial (owner, 2026-11-30): a small "Start free trial" button BESIDE the main button, on every card this button
    sits on (Pro card, daily-limit card and sheet, referral banner). Without an offer nothing changes: no row, same button.
  */
  // a GUEST sees it too (owner 2026-12-01: "anonymous should see the claim free trial everywhere") — the country's offer
  const guestOffer = useTrialOffer(plan === "pro" && enabled && !user);
  const trialOffer = plan !== "pro" ? null : user ? (options?.proTrial ?? null) : guestOffer;
  // the row and its layout live in the trial's own chunk (Phase 3: fewer bytes on every page this button is on); here, only the loader
  const [TrialRow, setTrialRow] = useState<TrialRow | null>(null);
  useEffect(() => {
    if (!trialOffer || TrialRow) return;
    let live = true;
    void import("@/features/monetization/pro-trial/trial-offer").then((m) => {
      if (live) setTrialRow(() => m.ProTrialRow);
    });
    return () => {
      live = false;
    };
  }, [trialOffer, TrialRow]);
  const beside = (main: ReactElement<{ className?: string }>) => (trialOffer && TrialRow ? <TrialRow offer={trialOffer}>{main}</TrialRow> : main);

  const go = () => {
    // Anonymous → sign up immediately, then come back to pricing.
    if (enabled && !user) {
      window.location.href = `/login?signup=1&next=${encodeURIComponent("/pricing")}`;
      return;
    }
    const label = plan === "business" ? "Business" : "Pro";
    region.open({
      title: `Get ${label}`,
      priceUsdCents: options?.walletPlans?.site?.[plan] ?? null,
      africa: () => postForCheckoutUrl("/api/checkout", { plan }),
      world: () => postWalletPay("/api/plans/wallet-pay", { target: "site_plan", plan, autoRenew: true }, `${label} is on.`),
      // the plan is on as soon as the wallet payment answers: the account page shows it
      onWorldPaid: () => {
        window.location.href = "/account?upgraded=1";
      },
    });
  };

  return (
    <>
      {beside(
        <button type="button" onClick={go} disabled={region.gate !== null} className={className}>
          {children}
        </button>,
      )}
      {region.gate}
    </>
  );
}
