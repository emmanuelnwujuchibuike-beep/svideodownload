import "server-only";

import { resolveCheckoutRate } from "@/lib/ai/character-replace/fx-rate-server";
import { quoteCheckout } from "@/lib/ai/character-replace/topup-fx";
import { getKorapayConfig, type KorapayConfig } from "@/lib/korapay/config";
import { korapayChannels, KORAPAY_LOCAL_CURRENCY } from "@/lib/korapay/client";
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

/**
 * The currency a member in `country` is charged in (owner 2026-12-11: "charge in local currency"): their own when Korapay
 * collects it and it is switched on (KORAPAY_LOCAL_CURRENCIES), otherwise naira. XAF / XOF have no minor unit, so they
 * cannot be pinned and matched exactly: those countries pay in naira.
 */
export function korapayLocalCurrency(country: string | null | undefined, cfg: KorapayConfig = getKorapayConfig()): string {
  const own = country ? KORAPAY_LOCAL_CURRENCY[country.toUpperCase()] : undefined;
  return own && cfg.localCurrencies.has(own) ? own : "NGN";
}

/** How the member can pay a charge in `currency`, in words for the checkout sheet (the same channels the checkout opens). */
export function korapayMethodsLabel(currency: string): string {
  const names: Record<string, string> = { card: "Card", bank_transfer: "Bank transfer", mobile_money: "Mobile money", pay_with_bank: "Pay with bank" };
  const list = korapayChannels(currency).map((c) => names[c] ?? c);
  // mobile money first where it exists: it is how most members there pay
  list.sort((a, b) => (a === "Mobile money" ? -1 : b === "Mobile money" ? 1 : 0));
  return list.length > 1 ? `${list.slice(0, -1).join(", ")} or ${list[list.length - 1]!.toLowerCase()}` : (list[0] ?? "Card");
}

export async function korapayChargeFor(usdCents: number, country: string | null | undefined, cfg: KorapayConfig = getKorapayConfig()): Promise<KorapayCharge> {
  if (!Number.isInteger(usdCents) || usdCents <= 0) return { ok: false };
  if (cfg.currency === "USD") return { ok: true, currency: "USD", amountMinor: usdCents, fxMinorPerUsd: null };
  const currency = korapayLocalCurrency(country, cfg);
  try {
    const cr = (await getLandingSettings()).frenzAiCharacterReplace;
    // the admin's manual rate is a NAIRA rate: it may stand in for naira only, never for cedis or shillings
    const rate = await resolveCheckoutRate({ ...cr, localMinorUnitsPerUsd: currency === "NGN" ? cr.localMinorUnitsPerUsd : 0, recharge: { ...cr.recharge, checkoutCurrency: currency } }, "USD");
    if (!rate || "error" in rate) {
      console.error("[korapay] no USD rate — checkout not opened", { currency });
      return { ok: false };
    }
    const q = quoteCheckout({ walletAmountCents: usdCents, walletCurrency: "USD", checkoutCurrency: currency, minorPerUsd: rate.minorPerUsd });
    if ("error" in q || q.currency !== currency || !Number.isInteger(q.amount) || q.amount <= 0) return { ok: false };
    return { ok: true, currency, amountMinor: q.amount, fxMinorPerUsd: q.minorPerUsd };
  } catch (e) {
    console.error("[korapay] rate lookup failed — checkout not opened", { error: e instanceof Error ? e.name : "unknown" });
    return { ok: false };
  }
}
