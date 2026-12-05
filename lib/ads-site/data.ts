import "server-only";

import { bestPromotion, formatSpecs, parseCatalog, priceFor, recommendedSize, type AdCatalog, type CatalogFormat } from "@/lib/ads-platform/offer";
import { getAdvertisePageData, readCatalog, type CaseStudy } from "@/lib/ads-platform/public-page";
import { type PublicAudience } from "@/lib/ads-platform/public-offer";
import { computeReach } from "@/lib/ads-platform/reach";
import { STUDIO_FULL_PROMOTION_ID } from "@/lib/ads-platform/studio";
import { viewsDiscountPercent, viewsRateFor, viewsTermsOf, type VolumeDiscount } from "@/lib/ads-platform/views-pricing";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Everything ad.frenzsave.com says about prices, placements, offers and audience — read when a page is (re)generated
 * (hourly), never per visitor, and rendered into the HTML so search engines read it (the old /advertise loaded its
 * placements and formats in the browser after paint, which a crawler never saw).
 *
 * Every number is the admin's live setting or a measurement. Nothing here is typed in by hand: a part with nothing real
 * to show is empty, and the page leaves that section out.
 */

/** Where a page scope is, in words. */
const SCOPE_WORDS: Record<string, string> = {
  all_pages: "Across Frenzsave",
  download: "The downloader",
  download_result: "The download result",
  feed: "The Feed",
  reels: "Reels",
  ai_reels: "AI Reels",
  ai: "Frenz AI pages",
  stories: "Stories",
  history: "History",
};

export interface PackagePrice {
  days: number;
  durationName: string;
  /** list price, US cents */
  list: number;
  /** after the live promotion, US cents */
  price: number;
  discountPercent: number;
  extraDays: number;
  promotionName: string | null;
}

export interface PlacementInfo {
  code: string;
  name: string;
  description: string | null;
  where: string[];
  format: { code: string; name: string; description: string | null; specs: string[]; recommended: string | null; media: string[] };
  /** fixed-length packages, shortest first; empty when none is sold */
  packages: PackagePrice[];
  /** CPM: US cents per 1,000 views, or null when this placement is not sold by views */
  cpmMinor: number | null;
  /** measured share of page views where it appears, 0–100, or null below the measurement floor */
  reachPercent: number | null;
}

export interface OfferInfo {
  id: string;
  name: string;
  description: string | null;
  discountPercent: number;
  extraDays: number;
  /** null = every placement */
  placementName: string | null;
  /** null = every length */
  durationName: string | null;
  endsAt: string | null;
}

export interface AdsSiteData {
  /** false when advertising is switched off or the catalog could not be read */
  open: boolean;
  applicationsOpen: boolean;
  placements: PlacementInfo[];
  /** lowest package price after promotions, US cents */
  fromPackageMinor: number | null;
  /** lowest CPM, US cents per 1,000 views */
  fromCpmMinor: number | null;
  views: { minViews: number; maxViews: number; step: number; discounts: VolumeDiscount[]; autoExtend: boolean; extensionDays: number } | null;
  offers: OfferInfo[];
  trialCreditCents: number;
  audience: PublicAudience;
  reachWindowDays: number;
  /** when the audience figures were measured (ISO), or null */
  audienceMeasuredAt: string | null;
  caseStudies: CaseStudy[];
  /** the creator referral programme: the live commission (null when off) and how long a referred business earns it */
  commissionPercent: number | null;
  referralWindowDays: number;
  /** the catalog's clock (ISO) — when these prices were read */
  pricesAt: string | null;
}

const EMPTY_AUDIENCE: PublicAudience = { activeVisitors: null, dailyViews: null, monthlyViews: null, topCountries: [], topCities: [], countries: [], cities: [], located: false };

function formatInfo(f: CatalogFormat): PlacementInfo["format"] {
  return { code: f.code, name: f.name, description: f.description, specs: formatSpecs(f), recommended: recommendedSize(f), media: f.media_types };
}

/** Pure, for the test: the live catalog (+ measured reach) → what the ad site shows. */
export function buildPlacements(cat: AdCatalog, reach: Record<string, number> | null, now: number = Date.now()): PlacementInfo[] {
  const terms = viewsTermsOf(cat);
  const formats = new Map(cat.formats.map((f) => [f.code, f]));
  const sellsFixed = cat.settings.fixed_enabled !== false;
  const out: PlacementInfo[] = [];
  for (const p of cat.placements) {
    const f = formats.get(p.format_code);
    if (!f) continue;
    const packages: PackagePrice[] = [];
    if (sellsFixed) {
      for (const d of [...cat.durations].sort((a, b) => a.days - b.days)) {
        const list = priceFor(cat, p.code, d.id);
        if (list === null || d.days <= 0) continue;
        const promo = bestPromotion(cat, p.code, d.id, now);
        const pct = promo?.discount_percent ?? 0;
        packages.push({ days: d.days, durationName: d.name, list, price: Math.max(0, list - Math.floor((list * pct) / 100)), discountPercent: pct, extraDays: promo?.extra_days ?? 0, promotionName: promo?.name ?? null });
      }
    }
    const cpmMinor = terms ? viewsRateFor(cat, terms, p.code) : null;
    if (!packages.length && cpmMinor === null) continue;
    out.push({
      code: p.code,
      name: p.name,
      description: p.description,
      where: [...new Set(p.page_scope.map((s) => SCOPE_WORDS[s] ?? s))],
      format: formatInfo(f),
      packages,
      cpmMinor,
      // 0% means the pages it shows on aren't in the page-view analytics yet (signed-in surfaces), not that nobody sees it:
      // a measured number that would mislead an advertiser is left out, like any figure below its floor
      reachPercent: reach?.[p.code] ? reach[p.code]! : null,
    });
  }
  // the widest reach first ("All slots"), then by price
  const low = (x: PlacementInfo) => Math.min(...x.packages.map((k) => k.price), x.cpmMinor ?? Infinity);
  return out.sort((a, b) => (b.code === "all_slots" ? 1 : 0) - (a.code === "all_slots" ? 1 : 0) || low(a) - low(b) || a.name.localeCompare(b.name));
}

/** Pure, for the test: the promotions live right now, in the words a visitor reads. */
export function liveOffers(cat: AdCatalog, now: number = Date.now()): OfferInfo[] {
  const placementName = new Map(cat.placements.map((p) => [p.code, p.name]));
  const durationName = new Map(cat.durations.map((d) => [d.id, d.name]));
  return cat.promotions
    .filter((p) => p.ends_at === null || Date.parse(p.ends_at) > now)
    .filter((p) => p.discount_percent > 0 || p.extra_days > 0)
    // the automatic "Studio is full" price drop is an inventory note, not an offer (and never stacks with one) — as public-summary
    .filter((p) => p.id !== STUDIO_FULL_PROMOTION_ID)
    // an offer must apply to something on sale: a priced package for its placement and/or length (a promotion on
    // "All slots, 30 days" when no 30-day All slots package is sold is not an offer anybody can take)
    .filter((p) => cat.prices.some((x) => x.currency === cat.settings.display_currency && placementName.has(x.placement_code) && (p.placement_code === null || x.placement_code === p.placement_code) && (p.duration_id === null || x.duration_id === p.duration_id)))
    .map((p) => ({
      id: p.id,
      name: p.name,
      // the admin's note is written for the admin ("set from Admin → …"), so the page describes the offer itself
      description: null,
      discountPercent: Math.round(p.discount_percent),
      extraDays: p.extra_days,
      placementName: p.placement_code ? (placementName.get(p.placement_code) ?? null) : null,
      durationName: p.duration_id ? (durationName.get(p.duration_id) ?? null) : null,
      endsAt: p.ends_at,
    }))
    .sort((a, b) => b.discountPercent - a.discountPercent || b.extraDays - a.extraDays);
}

async function measuredReach(): Promise<{ placements: Record<string, number> | null; windowDays: number }> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return { placements: null, windowDays: 30 };
  try {
    const db = createAdminClient();
    const { data } = await db.from("ad_placements").select("code, page_scope").eq("enabled", true);
    const r = await computeReach(db, (data ?? []) as { code: string; page_scope: string[] }[]);
    // empty when the counts came back short (seen during a busy local build); the next hourly regeneration fills it
    if (!r.placements) console.warn("[ads-site] reach empty this regeneration");
    return { placements: r.placements, windowDays: r.windowDays };
  } catch (e) {
    console.error("[ads-site] reach not measured", { error: String((e as { message?: string })?.message ?? e).slice(0, 200) });
    return { placements: null, windowDays: 30 };
  }
}

async function audienceMeasuredAt(): Promise<string | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  try {
    const { data } = await createAdminClient().from("ad_audience_stats").select("computed_at").limit(1).maybeSingle();
    return (data as { computed_at?: string } | null)?.computed_at ?? null;
  } catch {
    return null;
  }
}

/** The lowest CPM after the largest volume discount is NOT what a first campaign pays — so the "from" is the base rate. */
export function fromCpm(placements: readonly PlacementInfo[]): number | null {
  const rates = placements.map((p) => p.cpmMinor).filter((r): r is number => r !== null);
  return rates.length ? Math.min(...rates) : null;
}

export async function getAdsSiteData(): Promise<AdsSiteData> {
  const [raw, page, reach, measuredAt] = await Promise.all([readCatalog(), getAdvertisePageData(), measuredReach(), audienceMeasuredAt()]);
  const cat = parseCatalog(raw);
  const base = {
    trialCreditCents: page.trialCreditCents,
    audience: page.audience ?? EMPTY_AUDIENCE,
    reachWindowDays: reach.windowDays,
    audienceMeasuredAt: measuredAt,
    caseStudies: page.caseStudies,
    commissionPercent: page.commissionPercent,
    referralWindowDays: page.referralWindowDays,
  };
  if (!cat || !cat.settings.ads_enabled || cat.settings.display_currency !== "USD") {
    return { ...base, open: false, applicationsOpen: false, placements: [], fromPackageMinor: null, fromCpmMinor: null, views: null, offers: [], pricesAt: null };
  }
  const placements = buildPlacements(cat, reach.placements);
  const terms = viewsTermsOf(cat);
  const packagePrices = placements.flatMap((p) => p.packages.map((k) => k.price));
  return {
    ...base,
    open: placements.length > 0,
    applicationsOpen: cat.settings.applications_open,
    placements,
    fromPackageMinor: packagePrices.length ? Math.min(...packagePrices) : null,
    fromCpmMinor: fromCpm(placements),
    views: terms && placements.some((p) => p.cpmMinor !== null) ? { minViews: terms.minTarget, maxViews: terms.maxTarget, step: terms.step, discounts: terms.discounts ?? [], autoExtend: terms.autoExtend, extensionDays: terms.extensionDays } : null,
    offers: liveOffers(cat),
    pricesAt: cat.at || null,
  };
}

/** "$0.30", "$12", "$19.99" — USD cents. */
export function usd(cents: number): string {
  const major = cents / 100;
  return `$${major.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(major) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** The volume discount a views target earns — re-exported so a page needs one import. */
export { viewsDiscountPercent };

/** "4 December 2026" — a measurement date in words. */
export function longDate(iso: string | null): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : null;
}
