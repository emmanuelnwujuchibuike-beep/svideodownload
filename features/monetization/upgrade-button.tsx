"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState, type ComponentType, type ReactElement } from "react";

import { useUser } from "@/features/auth/use-user";
import { formatPlanPrice, oncePayLabel, usePaymentOptions } from "@/features/ai/wallet/payment-provider-picker";
import { WalletPlanButton } from "@/features/plans/wallet-plan-button";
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
 * - signed in → checkout: Flutterwave (USD, card) first, Paystack the backup (2026-10-23). The small link
 *   underneath asks for Paystack (NGN) — bank transfer or USSD, which Flutterwave payment plans cannot take.
 * - signed in, in NIGERIA (2026-10-24): two buttons with their prices — "Card — ₦…/month" (a Flutterwave subscription
 *   that renews) and "Bank transfer / USSD — ₦…" (one month paid once in naira). lib/payments/ng-plan-billing.ts.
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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // the Nigerian two-button prices: read only for a signed-in member (one request, when the button mounts)
  const options = usePaymentOptions(!!user);
  const ng = options?.ngBilling?.[plan];
  const ngButtons = ng && (ng.renew || ng.once || ng.quarter) ? ng : null;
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

  // the plan is on as soon as the wallet payment answers: the account page shows it
  const paidFromWallet = () => {
    window.location.href = "/account?upgraded=1";
  };

  const go = async (provider?: "paystack", billing?: "renew" | "once" | "quarter") => {
    // Anonymous → sign up immediately, then come back to pricing.
    if (enabled && !user) {
      window.location.href = `/login?signup=1&next=${encodeURIComponent("/pricing")}`;
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, ...(provider ? { provider } : {}), ...(billing ? { billing } : {}) }),
      });
      const json = await res.json();
      if (res.status === 401 && json.login) {
        window.location.href = `/login?signup=1&next=${encodeURIComponent("/pricing")}`;
        return;
      }
      if (json.url) {
        window.location.href = json.url as string;
        return;
      }
      setError(json.error ?? "Couldn't start checkout.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (user && ngButtons) {
    return (
      <>
        {ngButtons.renew
          ? beside(
              <button type="button" onClick={() => go(undefined, "renew")} disabled={loading} className={className}>
                {loading ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : <>Card — {formatPlanPrice(ngButtons.renew)}/month<span className="block text-[11px] font-medium opacity-80">Renews monthly · cancel anytime</span></>}
              </button>,
            )
          : null}
        {ngButtons.once ? (
          ngButtons.renew ? (
            <button type="button" onClick={() => go(undefined, "once")} disabled={loading} className="mt-2 block w-full rounded-xl border border-border px-3 py-2.5 text-center text-sm font-semibold transition hover:bg-secondary disabled:opacity-60">
              {oncePayLabel(ngButtons.once.currency)} — {formatPlanPrice(ngButtons.once)}
              <span className="block text-[11px] font-medium text-muted-foreground">1 month · doesn&apos;t renew</span>
            </button>
          ) : (
            // bank transfer / USSD, paid once — never beside the trial (owner, 2026-11-30: the free trial is for CARD payment only)
            <button type="button" onClick={() => go(undefined, "once")} disabled={loading} className={className}>
              {oncePayLabel(ngButtons.once.currency)} — {formatPlanPrice(ngButtons.once)}
              <span className="block text-[11px] font-medium text-muted-foreground">1 month · doesn&apos;t renew</span>
            </button>
          )
        ) : null}
        {ngButtons.quarter ? (
          <button type="button" onClick={() => go(undefined, "quarter")} disabled={loading} className="mt-2 block w-full rounded-xl border border-primary/40 bg-primary/5 px-3 py-2.5 text-center text-sm font-semibold transition hover:bg-primary/10 disabled:opacity-60">
            3 months — {formatPlanPrice(ngButtons.quarter)}
            <span className="block text-[11px] font-medium text-muted-foreground">Paid once · bank transfer, USSD or card · doesn&apos;t renew</span>
          </button>
        ) : null}
        {/* 0321: one month from the Frenz Coin wallet, renewed from it — no card, no checkout page */}
        <WalletPlanButton target="site_plan" plan={plan} cents={options?.walletPlans?.site?.[plan]} onPaid={paidFromWallet} />
        {error ? <p className="mt-2 text-center text-xs text-red-400">{error}</p> : null}
      </>
    );
  }

  return (
    <>
      {beside(
        <button type="button" onClick={() => go()} disabled={loading} className={className}>
          {loading ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : children}
        </button>,
      )}
      {/* Paystack (naira): only where naira is the member's money — a "bank transfer or USSD (NGN)" link meant nothing in Ghana or London */}
      {user && options?.market === "NG" ? (
        <button type="button" onClick={() => go("paystack")} disabled={loading} className="mt-2 block w-full text-center text-xs text-muted-foreground underline">
          Pay by bank transfer or USSD (NGN)
        </button>
      ) : null}
      {user ? <WalletPlanButton target="site_plan" plan={plan} cents={options?.walletPlans?.site?.[plan]} onPaid={paidFromWallet} /> : null}
      {error ? <p className="mt-2 text-center text-xs text-red-400">{error}</p> : null}
    </>
  );
}
