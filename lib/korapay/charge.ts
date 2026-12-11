import "server-only";

import { resolveCheckoutRate } from "@/lib/ai/character-replace/fx-rate-server";
import { quoteCheckout } from "@/lib/ai/character-replace/topup-fx";
import { getKorapayConfig, type KorapayConfig } from "@/lib/korapay/config";
import { getLandingSettings } from "@/lib/landing/settings";

import type { KorapayChargeAmount } from "./client";

/**
 * What a Korapay checkout charges for a dollar price (owner 2026-12-11: "let's just use the currency allowed for now").
 *
 *   KORAPAY_CURRENCY=NGN (default) → the dollar price converted into naira at the live rate (the same rate service, markup
 *                                    and manual fallback the admin sets for wallet top-ups), whole kobo. The member pays
 *                                    naira by card or bank transfer and Korapay settles naira.
 *   KORAPAY_CURRENCY=USD           → the dollar price as it is (Korapay converts with DCC, settles USD).
 *
 * The result is what the attempt row pins BEFORE Korapay is called; the verified charge must match it exactly. No rate
 * known = no checkout (never a guessed rate).
 */
export type KorapayCharge = (KorapayChargeAmount & { ok: true; fxMinorPerUsd: number | null }) | { ok: false };

export async function korapayChargeFor(usdCents: number, cfg: KorapayConfig = getKorapayConfig()): Promise<KorapayCharge> {
  if (!Number.isInteger(usdCents) || usdCents <= 0) return { ok: false };
  if (cfg.currency === "USD") return { ok: true, currency: "USD", amountMinor: usdCents, fxMinorPerUsd: null };
  try {
    const cr = (await getLandingSettings()).frenzAiCharacterReplace;
    const rate = await resolveCheckoutRate({ ...cr, recharge: { ...cr.recharge, checkoutCurrency: "NGN" } }, "USD");
    if (!rate || "error" in rate) {
      console.error("[korapay] no USD→NGN rate — checkout not opened");
      return { ok: false };
    }
    const q = quoteCheckout({ walletAmountCents: usdCents, walletCurrency: "USD", checkoutCurrency: "NGN", minorPerUsd: rate.minorPerUsd });
    if ("error" in q || q.currency !== "NGN" || !Number.isInteger(q.amount) || q.amount <= 0) return { ok: false };
    return { ok: true, currency: "NGN", amountMinor: q.amount, fxMinorPerUsd: q.minorPerUsd };
  } catch (e) {
    console.error("[korapay] rate lookup failed — checkout not opened", { error: e instanceof Error ? e.name : "unknown" });
    return { ok: false };
  }
}
