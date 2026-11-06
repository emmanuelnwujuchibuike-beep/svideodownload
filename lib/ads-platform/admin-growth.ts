import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

/**
 * Admin → Ads → Self-serve rules: the trial credit, the referral commission and the case studies (migration 0325). Slot
 * prices and approving or rejecting ads already have their screens (Part 7) and are not repeated here.
 */
type Db = SupabaseClient;

export const growthSettingsSchema = z
  .object({
    trial_enabled: z.boolean(),
    trial_credit_minor: z.number().int().min(0).max(100_000),
    referral_enabled: z.boolean(),
    referral_commission_bp: z.number().int().min(0).max(5000),
    referral_window_days: z.number().int().min(1).max(730),
    referral_hold_days: z.number().int().min(0).max(180),
  })
  .partial()
  .strict();

const https = z.string().trim().max(500).regex(/^https:\/\//, "Use an https link.");

export const caseStudySchema = z
  .object({
    id: z.string().uuid().optional(),
    business_name: z.string().trim().min(1).max(80),
    headline: z.string().trim().min(1).max(120),
    body: z.string().trim().min(1).max(800),
    result_label: z.string().trim().max(80).nullable().optional(),
    image_url: https.nullable().optional(),
    link_url: https.nullable().optional(),
    sort_order: z.number().int().min(0).max(999).optional(),
    published: z.boolean().optional(),
  })
  .strict();

const SETTINGS = "trial_enabled, trial_credit_minor, referral_enabled, referral_commission_bp, referral_window_days, referral_hold_days";

export interface GrowthState {
  /** null before 0325 runs */
  settings: Record<string, unknown> | null;
  caseStudies: Record<string, unknown>[];
  /** the last 30 days of house ads, counted apart from paid ads */
  house: { slot: string; impressions: number; clicks: number }[];
  trials: { used: number; flagged: number };
}

export async function loadGrowth(db: Db): Promise<GrowthState> {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const [settings, studies, house, used, flagged] = await Promise.all([
    db.from("ad_platform_settings").select(SETTINGS).limit(1).maybeSingle(),
    db.from("ad_case_studies").select("*").order("sort_order", { ascending: true }).limit(100),
    db.from("ad_house_daily").select("slot_id, impressions, clicks").gte("day", since).limit(1000),
    db.from("ad_trial_claims").select("id", { count: "exact" }).eq("status", "used").limit(1),
    db.from("ad_trial_claims").select("id", { count: "exact" }).neq("status", "released").contains("flags", ["duplicate_device"]).limit(1),
  ]);
  const totals = new Map<string, { slot: string; impressions: number; clicks: number }>();
  for (const r of (house.data ?? []) as { slot_id: string; impressions: number; clicks: number }[]) {
    const t = totals.get(r.slot_id) ?? { slot: r.slot_id, impressions: 0, clicks: 0 };
    t.impressions += Number(r.impressions);
    t.clicks += Number(r.clicks);
    totals.set(r.slot_id, t);
  }
  return {
    settings: settings.error ? null : (settings.data as Record<string, unknown> | null),
    caseStudies: (studies.data ?? []) as Record<string, unknown>[],
    house: [...totals.values()].sort((a, b) => b.impressions - a.impressions),
    trials: { used: used.count ?? 0, flagged: flagged.count ?? 0 },
  };
}

export async function saveGrowthSettings(db: Db, patch: z.infer<typeof growthSettingsSchema>): Promise<void> {
  const { error } = await db.from("ad_platform_settings").update(patch).eq("id", true);
  if (error) throw new Error(error.message);
}

export async function saveCaseStudy(db: Db, adminId: string, input: z.infer<typeof caseStudySchema>): Promise<string> {
  const { id, ...row } = input;
  if (id) {
    const { error } = await db.from("ad_case_studies").update({ ...row, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) throw new Error(error.message);
    return id;
  }
  const { data, error } = await db.from("ad_case_studies").insert({ ...row, created_by: adminId }).select("id").single();
  if (error || !data) throw new Error(error?.message ?? "not saved");
  return data.id as string;
}

export async function deleteCaseStudy(db: Db, id: string): Promise<void> {
  const { error } = await db.from("ad_case_studies").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
