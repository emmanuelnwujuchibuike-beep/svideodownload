import { NextResponse } from "next/server";

import { getLandingSettings } from "@/lib/landing/settings";
import { ngPlanBilling } from "@/lib/payments/ng-plan-billing";
import { paymentOptions } from "@/lib/payments/options";
import { localCurrencyFor } from "@/lib/payments/flutterwave-charge";
import { limitRegion } from "@/lib/geo/limit-region";
import { paymentCountry, paymentMarket } from "@/lib/payments/router";
import { walletPlanPrices } from "@/lib/plans/wallet-plans";
import { cryptoDepositOptions } from "@/lib/crypto/deposits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/payments/options — which payment providers the top-up and plan
 * sheets may offer this visitor (lib/payments/options.ts). Fetched only when a
 * sheet opens. The market is the edge's (never the browser's); no secret or
 * id leaves — provider names, and in Nigeria the two plan buttons' prices.
 */
export async function GET(request: Request) {
  const settings = await getLandingSettings();
  const market = paymentMarket(request.headers);
  const country = paymentCountry(request.headers);
  const options = await paymentOptions(market, country, settings.frenzAiPlans, settings.frenzAiCurrency);
  // Nigeria (2026-10-24), and Ghana / Kenya / South Africa in their own currency (2026-10-26): the two plan buttons, each
  // with the amount it charges (display only — the checkout re-decides)
  const ngBilling = localCurrencyFor(market, country) ? await ngPlanBilling(settings.frenzAiPlans, settings.frenzAiCurrency, market, country).catch(() => null) : null;
  // 0321: what each plan costs from the Frenz Coin wallet (cents; null = not offered) — global, no provider involved
  const walletPlans = await walletPlanPrices().catch(() => null);
  // 0319: stablecoin deposits switched on — Subscribe offers "Crypto" (a deposit, then the wallet pays — 0320)
  const crypto = cryptoDepositOptions(settings.frenzCoin).length > 0;
  // the Pro free trial (0332, Phase 4C): only while the trial or the owner-only pilot is on is the session even read —
  // ordinary traffic pays nothing; an account outside the pilot allowlist gets null
  // the trial's country is the DEVICE's location first, then the IP — a VPN cannot change it (owner 2026-12-01)
  const proTrial = await proTrialOffer(limitRegion(request.headers).country);
  return NextResponse.json({ ...options, ngBilling, market, walletPlans, crypto, proTrial }, { headers: { "cache-control": "private, no-store" } });
}

async function proTrialOffer(country: string) {
  try {
    const { getProTrialConfig } = await import("@/lib/trial/config");
    const config = await getProTrialConfig();
    if (!config.enabled && !config.pilot.enabled) return null;
    const { createClient } = await import("@/lib/supabase/server");
    const {
      data: { user },
    } = await (await createClient()).auth.getUser();
    // a guest sees the trial too (owner 2026-12-01); signing up comes first when they tap it
    if (!user) {
      const { getGuestTrialOffer } = await import("@/lib/trial/engine");
      return await getGuestTrialOffer(country);
    }
    const { getProTrialOffer } = await import("@/lib/trial/pro-trial-source");
    return await getProTrialOffer(user.id, country);
  } catch {
    return null;
  }
}
