import "server-only";

import { createClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";

import { parseCatalog } from "./offer";
import { priceSheet, publicAudience, type AudienceRow, type PriceSheet, type PublicAudience } from "./public-offer";

export interface CaseStudy {
  id: string;
  businessName: string;
  headline: string;
  body: string;
  resultLabel: string | null;
  imageUrl: string | null;
  linkUrl: string | null;
}

export interface AdvertisePageData {
  sheet: PriceSheet;
  audience: PublicAudience;
  caseStudies: CaseStudy[];
  /** 0 when the trial is off, or before 0325 runs */
  trialCreditCents: number;
  /** the live commission, for the creators' section; null when the programme is off */
  commissionPercent: number | null;
  /** how long a referred business earns its creator a commission */
  referralWindowDays: number;
}

export const NOTHING: AdvertisePageData = { sheet: { days: [], rows: [], fromPerDayCents: null }, audience: publicAudience(null), caseStudies: [], trialCreditCents: 0, commissionPercent: null, referralWindowDays: 90 };

export async function loadAudienceRow(): Promise<AudienceRow | null> {
  try {
    const { data, error } = await createAdminClient().from("ad_audience_stats").select("active_visitors_30d, views_30d, views_daily, location_views, countries, cities, computed_at").limit(1).maybeSingle();
    return error ? null : ((data as AudienceRow | null) ?? null);
  } catch {
    return null;
  }
}

/** The prices are public (the browser reads the same catalog), so they come with the public key, which every build has. */
export async function readCatalog(): Promise<unknown> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return null;
  try {
    const { data, error } = await createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } }).rpc("ad_catalog");
    return error ? null : data;
  } catch {
    return null;
  }
}

/**
 * Read when /advertise is generated (hourly, and on an admin save), never per visitor, so a visit costs nothing but the
 * static file. Each part fails open on its own: a section with nothing real to say simply isn't shown.
 */
export async function getAdvertisePageData(): Promise<AdvertisePageData> {
  const catalog = await readCatalog();
  const sheet = priceSheet(parseCatalog(catalog));
  // the GitHub build has no service key (it is read at runtime only): the prices still ship, the rest arrives on the
  // live server's first regeneration (hourly, see app/(marketing)/advertise/page.tsx)
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return { ...NOTHING, sheet };
  const db = createAdminClient();
  const [settings, row, studies] = await Promise.all([
    Promise.resolve(db.from("ad_platform_settings").select("trial_enabled, trial_credit_minor, referral_enabled, referral_commission_bp, referral_window_days").limit(1).maybeSingle()).catch(() => ({ data: null, error: true })),
    loadAudienceRow(),
    Promise.resolve(db.from("ad_case_studies").select("id, business_name, headline, body, result_label, image_url, link_url").eq("published", true).order("sort_order", { ascending: true }).limit(12)).catch(() => ({ data: null, error: true })),
  ]);
  const s = settings.error ? null : (settings.data as { trial_enabled?: boolean; trial_credit_minor?: number; referral_enabled?: boolean; referral_commission_bp?: number; referral_window_days?: number } | null);
  return {
    sheet,
    audience: publicAudience(row),
    caseStudies: (studies.error ? [] : ((studies.data ?? []) as { id: string; business_name: string; headline: string; body: string; result_label: string | null; image_url: string | null; link_url: string | null }[])).map((c) => ({
      id: c.id, businessName: c.business_name, headline: c.headline, body: c.body, resultLabel: c.result_label, imageUrl: c.image_url, linkUrl: c.link_url,
    })),
    trialCreditCents: s?.trial_enabled ? Number(s.trial_credit_minor ?? 0) : 0,
    commissionPercent: s?.referral_enabled ? Number(s.referral_commission_bp ?? 0) / 100 : null,
    referralWindowDays: Number(s?.referral_window_days ?? 90) || 90,
  };
}
