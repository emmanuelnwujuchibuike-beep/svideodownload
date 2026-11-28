import { createAdminClient } from "@/lib/supabase/admin";

import { cleanSale, type SeasonSale } from "./sale";

/**
 * Editable display pricing for the /pricing page. Stored in the `settings` table
 * (key `pricing`) so an admin can change the shown prices without a redeploy.
 * NOTE: this is the DISPLAYED price only — the amount actually charged is set on
 * the Paystack plan. Keep them in sync.
 */

export interface PricingTier {
  name: string;
  price: string; // includes currency symbol, e.g. "$4.99" or "₦2,500" — what the member PAYS
  period: string; // e.g. "/mo"
  /**
   * The ORIGINAL price, shown crossed out beside `price` (owner, 2026-11-27: "the initial Pro and Business price should
   * be set by admin, and a discount price — the current price I set now — should show, slashing the old price").
   * "" = no slash. Shown only when it is really higher than `price`.
   */
  originalPrice?: string;
}

// the season sale (2026-11-27) — its pure, client-safe rules live in ./sale
export type { SeasonSale } from "./sale";

export interface Pricing {
  pro: PricingTier;
  business: PricingTier;
  sale?: SeasonSale;
  /**
   * 3-month prepaid bundles for members in NIGERIA (owner, 2026-10-24: "Nigeria users … 3months for 4.99 … 3 months
   * business plan for 12.99"): paid once in naira at today's rate (bank transfer, USSD, card), three months, nothing
   * renews. A plain US-dollar price ("$4.99"); "" = that bundle is not offered. Shown on its own button with the naira amount.
   */
  ngQuarterly?: { pro: string; business: string };
}

const hasSupabase =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL &&
  !!process.env.SUPABASE_SERVICE_ROLE_KEY;

export const DEFAULT_PRICING: Pricing = {
  pro: {
    name: "Pro",
    price: process.env.PRICE_DISPLAY_PRO || "$4.99",
    period: "/mo",
  },
  business: {
    name: "Business",
    price: process.env.PRICE_DISPLAY_BUSINESS || "$9.99",
    period: "/mo",
  },
};

/**
 * The admin editor (features/admin/pricing-editor.tsx) is a bare text input
 * with no format validation, so a price typed without its symbol — "4.99"
 * instead of "$4.99" — is stored exactly as typed and renders on /pricing
 * looking like a broken currency (found via screenshot review, 2026-08-26).
 *
 * Only normalizes a value that starts with a DIGIT — the actual shape of that
 * bug. A price already carrying a symbol (`$4.99`, `₦2,500` — the docblock
 * above explicitly allows non-`$` currencies) is left exactly as entered.
 */
function normalizePrice(price: string): string {
  return /^\d/.test(price) ? `$${price}` : price;
}

export async function getPricing(): Promise<Pricing> {
  return (await readPricing()) ?? DEFAULT_PRICING;
}

/**
 * The admin's prices, or null when they could not be READ (no database, or the read failed). `getPricing` turns null
 * into the built-in defaults for /pricing; the upgrade prompts (GET /api/pricing) must not: a failed read there showed
 * the built-in "$4.99" on the result card — the old Pro price, and the admin's crossed-out Business price — with no
 * slash (owner, 2026-11-27: "the pricing on the result card is showing the business price and no slashing").
 * A settings row that does not exist yet is not a failure: the defaults ARE the prices then.
 */
export async function readPricing(): Promise<Pricing | null> {
  if (!hasSupabase) return null;
  try {
    const db = createAdminClient();
    const { data, error } = await db
      .from("settings")
      .select("value")
      .eq("key", "pricing")
      .maybeSingle();
    if (error) return null;
    const v = (data?.value ?? null) as Partial<Pricing> | null;
    if (!v) return DEFAULT_PRICING;
    const merged = {
      pro: { ...DEFAULT_PRICING.pro, ...(v.pro ?? {}) },
      business: { ...DEFAULT_PRICING.business, ...(v.business ?? {}) },
    };
    const q = v.ngQuarterly;
    const original = (t: PricingTier) => (typeof t.originalPrice === "string" && t.originalPrice.trim() ? normalizePrice(t.originalPrice.trim()) : "");
    return {
      pro: { ...merged.pro, price: normalizePrice(merged.pro.price), originalPrice: original(merged.pro) },
      business: {
        ...merged.business,
        price: normalizePrice(merged.business.price),
        originalPrice: original(merged.business),
      },
      sale: cleanSale(v.sale),
      ngQuarterly: {
        pro: typeof q?.pro === "string" && q.pro.trim() ? normalizePrice(q.pro.trim()) : "",
        business: typeof q?.business === "string" && q.business.trim() ? normalizePrice(q.business.trim()) : "",
      },
    };
  } catch {
    return null;
  }
}

export async function setPricing(p: Pricing): Promise<void> {
  const db = createAdminClient();
  // a save that does not name the Nigeria bundles or the sale keeps them (an older editor must never wipe them)
  let value: Pricing = p;
  if (p.ngQuarterly === undefined || p.sale === undefined) {
    const { data } = await db.from("settings").select("value").eq("key", "pricing").maybeSingle();
    const stored = data?.value as Partial<Pricing> | null;
    if (p.ngQuarterly === undefined && stored?.ngQuarterly) value = { ...value, ngQuarterly: stored.ngQuarterly };
    if (p.sale === undefined && stored?.sale) value = { ...value, sale: stored.sale };
  }
  await db
    .from("settings")
    .upsert({ key: "pricing", value }, { onConflict: "key" });
}
