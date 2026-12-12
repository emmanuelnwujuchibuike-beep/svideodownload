import "server-only";

import { resolveCheckoutRate } from "@/lib/ai/character-replace/fx-rate-server";
import { quoteCheckout } from "@/lib/ai/character-replace/topup-fx";
import { bachsMethodsLabel } from "@/lib/bachs/client";
import { getLandingSettings } from "@/lib/landing/settings";

/**
 * What a Bachs checkout charges for a dollar price (owner 2026-12-11: "bill users outside nigeria in usd … it shouldnt
 * convert to the price in our side anymore … naira for nigeria users alone"):
 *
 *   Nigeria                → naira: the dollar price at the live rate (the admin's top-up rate service, markup and
 *                            manual naira rate), whole kobo — card or bank transfer.
 *   the rest of Africa     → the dollar price exactly as it is, by card. No conversion on our side.
 *
 * The result is what the attempt pins BEFORE Bachs is called; the verified charge must match it exactly. No naira rate
 * known = no Nigerian checkout (never a guessed rate).
 */
export type BachsCharge = { ok: true; currency: "NGN" | "USD"; amountMinor: number; fxMinorPerUsd: number | null } | { ok: false };

export const bachsCurrencyFor = (country: string | null | undefined): "NGN" | "USD" => ((country ?? "").toUpperCase() === "NG" ? "NGN" : "USD");

export async function bachsChargeFor(usdCents: number, country: string | null | undefined): Promise<BachsCharge> {
  if (!Number.isInteger(usdCents) || usdCents <= 0) return { ok: false };
  if (bachsCurrencyFor(country) === "USD") return { ok: true, currency: "USD", amountMinor: usdCents, fxMinorPerUsd: null };
  try {
    const cr = (await getLandingSettings()).frenzAiCharacterReplace;
    const rate = await resolveCheckoutRate({ ...cr, recharge: { ...cr.recharge, checkoutCurrency: "NGN" } }, "USD");
    if (!rate || "error" in rate) {
      console.error("[bachs] no USD→NGN rate — checkout not opened");
      return { ok: false };
    }
    const q = quoteCheckout({ walletAmountCents: usdCents, walletCurrency: "USD", checkoutCurrency: "NGN", minorPerUsd: rate.minorPerUsd });
    if ("error" in q || q.currency !== "NGN" || !Number.isInteger(q.amount) || q.amount < 10_000) return { ok: false };
    return { ok: true, currency: "NGN", amountMinor: q.amount, fxMinorPerUsd: q.minorPerUsd };
  } catch (e) {
    console.error("[bachs] rate lookup failed — checkout not opened", { error: e instanceof Error ? e.name : "unknown" });
    return { ok: false };
  }
}

export { bachsMethodsLabel };
