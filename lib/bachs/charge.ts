import "server-only";

import { resolveCheckoutRate } from "@/lib/ai/character-replace/fx-rate-server";
import { quoteCheckout } from "@/lib/ai/character-replace/topup-fx";
import { getLandingSettings } from "@/lib/landing/settings";

/**
 * What a Bachs checkout charges (owner 2026-12-12):
 *
 *   Nigeria            → a NAIRA checkout — "Nigeria payment goes to my naira Bachs account, not my USD account", and a
 *                        Nigerian never sees USD on checkout. The dollar price at the live rate (the admin's rate
 *                        service, markup and manual naira rate), whole kobo. Bachs shows naira and settles naira.
 *   the rest of Africa → the DOLLAR price as it is; Bachs converts it on its own page and settles dollars.
 *
 * 🔴 Nothing of this is shown on OUR payment sheet (owner, same day: no naira line, no country wording there) — the
 * member sees their currency on Bachs's checkout only.
 *
 * The result is what the attempt row pins BEFORE Bachs is called; the verified charge must match it exactly. No naira
 * rate known = no Nigerian checkout (never a guessed rate).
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
    // Bachs's naira minimum is ₦100
    if ("error" in q || q.currency !== "NGN" || !Number.isInteger(q.amount) || q.amount < 10_000) return { ok: false };
    return { ok: true, currency: "NGN", amountMinor: q.amount, fxMinorPerUsd: q.minorPerUsd };
  } catch (e) {
    console.error("[bachs] rate lookup failed — checkout not opened", { error: e instanceof Error ? e.name : "unknown" });
    return { ok: false };
  }
}
