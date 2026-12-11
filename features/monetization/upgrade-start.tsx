"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { postForCheckoutUrl, postWalletPay, usePaymentRegion } from "@/features/payments/use-payment-region";

/**
 * The visitor already said "upgrade" on the ad, so the page opens the payment at once — since 2026-12-11 that is the
 * region page (owner: every paid button opens it first): Africa goes on to Korapay (POST /api/checkout, the same call
 * the Upgrade button makes), the rest of the world pays from the Frenz Coin wallet. Closing it leaves a way on (choose
 * again, or see the plans) — never a blank page. The server decides the price.
 */
export function UpgradeStart({ plan }: { plan: "pro" | "business" }) {
  const region = usePaymentRegion();
  const opened = useRef(false);
  const [asked, setAsked] = useState(false);

  const ask = useCallback(() => {
    const label = plan === "business" ? "Business" : "Pro";
    setAsked(true);
    region.open({
      title: `Get ${label}`,
      priceUsdCents: null,
      africa: async () => {
        const r = await postForCheckoutUrl("/api/checkout", { plan });
        if (!r.ok && r.error === "Please sign in first.") window.location.href = `/login?signup=1&next=${encodeURIComponent("/account/upgrade")}`;
        return r;
      },
      world: () => postWalletPay("/api/plans/wallet-pay", { target: "site_plan", plan, autoRenew: true }, `${label} is on.`),
      onWorldPaid: () => {
        window.location.href = "/account?upgraded=1";
      },
    });
  }, [plan, region]);

  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    ask();
  }, [ask]);

  return (
    <div className="mx-auto flex min-h-[60dvh] w-full max-w-sm flex-col items-center justify-center gap-4 px-6 text-center">
      {asked && region.gate === null ? (
        <>
          <p className="text-[15px] font-semibold">Choose where you&apos;re paying from to continue.</p>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={ask} className="inline-flex min-h-11 items-center rounded-full bg-foreground px-5 text-sm font-semibold text-background">
              Continue
            </button>
            <Link href="/pricing" className="inline-flex min-h-11 items-center rounded-full bg-secondary px-5 text-sm font-semibold">
              See plans
            </Link>
          </div>
        </>
      ) : (
        <>
          <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" aria-hidden />
          <p role="status" className="text-[15px] font-semibold">
            Opening payment…
          </p>
        </>
      )}
      {region.gate}
    </div>
  );
}
