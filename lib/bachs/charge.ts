import "server-only";

import { resolveCheckoutRate } from "@/lib/ai/character-replace/fx-rate-server";
import { quoteCheckout } from "@/lib/ai/character-replace/topup-fx";
import { getLandingSettings } from "@/lib/landing/settings";
import { cardUsdSettings } from "@/lib/bachs/card-usd-switch";
import { CARD_USD_COOKIE, CARD_USD_METHODS, cardUsdPicked } from "@/lib/payments/pay-method-cookie";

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
export type BachsCharge = { ok: true; currency: "NGN" | "USD"; amountMinor: number; fxMinorPerUsd: number | null; methods?: readonly string[] } | { ok: false };

/** Did the member tap "Pay by card in USD" on the sheet (lib/payments/pay-method-cookie.ts)? Outside a request: no. */
async function cardUsdRequested(): Promise<boolean> {
  try {
    const { cookies } = await import("next/headers");
    return cardUsdPicked((await cookies()).get(CARD_USD_COOKIE)?.value);
  } catch {
    return false;
  }
}

export const bachsCurrencyFor = (country: string | null | undefined): "NGN" | "USD" => ((country ?? "").toUpperCase() === "NG" ? "NGN" : "USD");

/**
 * `minorPerUsd`: a fixed naira rate (kobo per $1) set by the admin for this purchase — the Frenz Coin buying rate.
 * Absent = the live checkout rate.
 */
export async function bachsChargeFor(usdCents: number, country: string | null | undefined, opts: { cardUsd?: boolean; minorPerUsd?: number | null } = {}): Promise<BachsCharge> {
  if (!Number.isInteger(usdCents) || usdCents <= 0) return { ok: false };
  // "Pay by card in USD" (owner 2026-12-13, for Ghana): a card-only dollar checkout outside Nigeria. Nigeria never gets
  // it (owner 2026-12-14: "That USD card check shouldn't be showing for Nigeria users") — a naira checkout as always.
  const nigeria = bachsCurrencyFor(country) === "NGN";
  // and only while the admin switch is on (owner 2026-12-14: Bachs has USD card under review — hidden until approved)
  if (!nigeria && (opts.cardUsd ?? (await cardUsdRequested()))) {
    const card = await cardUsdSettings();
    /*
      + the admin's card fee (owner 2026-12-14): a USD card payment lands in the Bachs USD wallet, which costs $1 to
      withdraw, so it is not charged the same as a local-currency payment. Only Bachs's amount carries it — every caller
      pins this amountMinor as what Bachs must charge and credits the dollar price it passed in, never this total.
    */
    if (card.on) return { ok: true, currency: "USD", amountMinor: usdCents + card.feeCents, fxMinorPerUsd: null, methods: CARD_USD_METHODS };
  }
  if (bachsCurrencyFor(country) === "USD") return { ok: true, currency: "USD", amountMinor: usdCents, fxMinorPerUsd: null };
  try {
    const fixed = opts.minorPerUsd && Number.isSafeInteger(opts.minorPerUsd) && opts.minorPerUsd > 0 ? opts.minorPerUsd : null;
    const cr = fixed ? null : (await getLandingSettings()).frenzAiCharacterReplace;
    const rate = fixed ? { minorPerUsd: fixed } : await resolveCheckoutRate({ ...cr!, recharge: { ...cr!.recharge, checkoutCurrency: "NGN" } }, "USD");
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
