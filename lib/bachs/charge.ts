import "server-only";

/**
 * What a Bachs checkout charges (owner 2026-12-12: "since Bachs already converts currency … users click checkout, it
 * shows the price in their currency as Bachs does in USD … the currency converter and the country write-up were for
 * Kora, not for Bachs"): the DOLLAR price, exactly as members are shown it, for everyone in Africa. Bachs converts it
 * on its own checkout page into the member's currency (naira for Nigeria) and offers their local ways to pay.
 * No conversion on our side, no rate lookup.
 *
 * The result is what the attempt row pins BEFORE Bachs is called; the verified charge must match it exactly.
 */
export type BachsCharge = { ok: true; currency: "USD"; amountMinor: number; fxMinorPerUsd: null } | { ok: false };

export async function bachsChargeFor(usdCents: number, _country?: string | null): Promise<BachsCharge> {
  if (!Number.isInteger(usdCents) || usdCents <= 0) return { ok: false };
  return { ok: true, currency: "USD", amountMinor: usdCents, fxMinorPerUsd: null };
}
