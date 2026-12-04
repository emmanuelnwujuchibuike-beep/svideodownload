import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { parseCatalog } from "./offer";
import { STUDIO_FULL_PROMOTION_ID } from "./studio";

/**
 * What the PUBLIC landing page may say about advertising — read on the server
 * when the page is (re)generated, never per visitor (Landing brief §27, §35:
 * "do not load the ad-serving engine … use cached public configuration").
 *
 * Only discovery facts: whether advertising is on, the human names of the
 * placements an admin has enabled, and a promotion that is live right now. No
 * prices (they belong to /advertise, where they are read live), no campaign, no
 * advertiser. The source is the same public `ad_catalog()` the application
 * reads, so an admin's switch reaches here too — at the page's regeneration
 * cadence, which is why the CTA always goes to /advertise for the live state.
 */
export interface PublicAdSummary {
  enabled: boolean;
  placements: string[];
  promotion: { name: string; extraDays: number; discountPercent: number; endsAt: string | null } | null;
}

const OFF: PublicAdSummary = { enabled: false, placements: [], promotion: null };

/** Pure, for the test: catalog JSON → the summary. */
export function summarizeCatalog(raw: unknown, now: number = Date.now()): PublicAdSummary {
  const cat = parseCatalog(raw);
  if (!cat || !cat.settings.ads_enabled) return OFF;
  const enabledFormats = new Set(cat.formats.map((f) => f.code));
  const placements = [...new Set(cat.placements.filter((p) => enabledFormats.has(p.format_code)).map((p) => p.name.trim()).filter(Boolean))];
  const live = cat.promotions
    // 0337: the automatic "Studio is full" price drop is All slots only, never a site-wide badge
    .filter((p) => p.id !== STUDIO_FULL_PROMOTION_ID)
    .filter((p) => !p.ends_at || Date.parse(p.ends_at) > now)
    .filter((p) => p.extra_days > 0 || p.discount_percent > 0)
    .sort((a, b) => b.extra_days - a.extra_days || b.discount_percent - a.discount_percent)[0];
  return {
    enabled: true,
    placements,
    promotion: live ? { name: live.name, extraDays: live.extra_days, discountPercent: live.discount_percent, endsAt: live.ends_at ?? null } : null,
  };
}

/**
 * The discount the "Advertise on Frenz" button may claim (owner, 2026-11-29: "put a 50% off discount on it … so they
 * know there's a discount" — decided: the LIVE promotion from Admin → Ads promotions, nothing when none is live). Only
 * a real, live percentage; read when the landing / /downloads page is (re)generated, never per visitor.
 */
export interface AdDiscount {
  percent: number;
  /** when the promotion ends — the badge hides itself after it (features/downloads/discount-badge.tsx) */
  endsAt: string | null;
}

export function adDiscountOf(s: PublicAdSummary): AdDiscount | null {
  const pct = s.promotion?.discountPercent ?? 0;
  return s.enabled && s.promotion && Number.isFinite(pct) && pct > 0 ? { percent: Math.min(90, Math.round(pct)), endsAt: s.promotion.endsAt } : null;
}

export async function getAdDiscount(): Promise<AdDiscount | null> {
  return adDiscountOf(await getPublicAdSummary());
}

export async function getPublicAdSummary(): Promise<PublicAdSummary> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return OFF;
  try {
    const { data, error } = await createAdminClient().rpc("ad_catalog");
    return error ? OFF : summarizeCatalog(data);
  } catch {
    return OFF;
  }
}
