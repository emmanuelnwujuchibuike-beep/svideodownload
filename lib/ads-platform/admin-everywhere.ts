import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { recordConfigChange } from "@/lib/platform/config-audit";

import { AdminFormatError } from "./admin-platform";

/**
 * Admin → Ads → Self-serve rules → Promote a post (0363). The owner's one Everywhere price (owner, 2026-12-19): an
 * on/off switch, a price per campaign period (US dollars, like every ad price), and one rate per 1,000 views. Off by
 * default — nothing is sold until the owner sets a price and switches it on. A change applies to the NEXT quote; a
 * priced promotion keeps its snapshot. Every change goes to the config audit log, like the views settings.
 */
type Db = SupabaseClient;

export const everywherePatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    /** US cents per 1,000 views; null = not sold by views */
    viewsRatePer1000Minor: z.number().int().min(1).max(1_000_000).nullable().optional(),
    price: z.object({ durationId: z.string().uuid(), priceMinor: z.number().int().min(1).max(100_000_000), enabled: z.boolean() }).strict().optional(),
  })
  .strict();
export type EverywherePatch = z.infer<typeof everywherePatchSchema>;

export interface EverywhereAdmin {
  enabled: boolean;
  viewsRatePer1000Minor: number | null;
  durations: { id: string; name: string; days: number; enabled: boolean }[];
  prices: { durationId: string; priceMinor: number; enabled: boolean }[];
}

/** null before 0363 runs: the panel says so instead of failing. */
export async function loadEverywhereAdmin(db: Db): Promise<EverywhereAdmin | null> {
  const [s, du, pr] = await Promise.all([
    db.from("ad_platform_settings").select("everywhere_enabled, everywhere_views_rate_per_1000_minor").eq("id", true).maybeSingle(),
    db.from("ad_durations").select("id, name, duration_days, enabled").order("duration_days", { ascending: true }),
    db.from("ad_everywhere_prices").select("duration_id, price_minor, enabled").eq("currency", "USD"),
  ]);
  if (s.error || pr.error || du.error || !s.data) return null;
  const row = s.data as { everywhere_enabled: boolean; everywhere_views_rate_per_1000_minor: number | null };
  return {
    enabled: row.everywhere_enabled === true,
    viewsRatePer1000Minor: row.everywhere_views_rate_per_1000_minor === null ? null : Number(row.everywhere_views_rate_per_1000_minor),
    durations: ((du.data ?? []) as { id: string; name: string; duration_days: number; enabled: boolean }[]).map((d) => ({ id: d.id, name: d.name, days: Number(d.duration_days), enabled: d.enabled })),
    prices: ((pr.data ?? []) as { duration_id: string; price_minor: number; enabled: boolean }[]).map((p) => ({ durationId: p.duration_id, priceMinor: Number(p.price_minor), enabled: p.enabled })),
  };
}

/** Can it go on sale? Something to sell must exist first: a live price, or a views rate. */
export function everywhereProblem(next: Pick<EverywhereAdmin, "enabled" | "viewsRatePer1000Minor" | "prices">): string | null {
  if (!next.enabled) return null;
  if (!next.prices.some((p) => p.enabled) && next.viewsRatePer1000Minor === null) return "Set a price for at least one period (or a rate per 1,000 views) before switching it on.";
  return null;
}

export async function saveEverywhere(db: Db, adminId: string, patch: EverywherePatch): Promise<EverywhereAdmin | null> {
  const cur = await loadEverywhereAdmin(db);
  if (!cur) throw new AdminFormatError("Promote a post needs migration 0363 — run it, then save again.");
  const now = new Date().toISOString();
  if (patch.price) {
    const p = patch.price;
    if (!cur.durations.some((d) => d.id === p.durationId)) throw new AdminFormatError("No such campaign length.");
    const was = cur.prices.find((x) => x.durationId === p.durationId) ?? null;
    const next = cur.prices.filter((x) => x.durationId !== p.durationId).concat({ durationId: p.durationId, priceMinor: p.priceMinor, enabled: p.enabled });
    // turning off the last price of a live Everywhere would stop it being sold without anyone deciding that
    const problem = everywhereProblem({ ...cur, prices: next });
    if (problem) throw new AdminFormatError("That's the last way to buy it — switch Promote a post off first.");
    const { error } = await db.from("ad_everywhere_prices").upsert({ duration_id: p.durationId, currency: "USD", price_minor: p.priceMinor, enabled: p.enabled, updated_at: now }, { onConflict: "duration_id,currency" });
    if (error) throw new AdminFormatError("The database refused that value.");
    recordConfigChange({ actorId: adminId, surface: "ad_pricing", targetId: `everywhere_price:${p.durationId}:USD`, action: "everywhere.price", before: was, after: p });
  }
  const settings: Record<string, unknown> = {};
  if (patch.enabled !== undefined) settings.everywhere_enabled = patch.enabled;
  if (patch.viewsRatePer1000Minor !== undefined) settings.everywhere_views_rate_per_1000_minor = patch.viewsRatePer1000Minor;
  if (Object.keys(settings).length) {
    const after = await loadEverywhereAdmin(db);
    const problem = everywhereProblem({
      enabled: patch.enabled ?? cur.enabled,
      viewsRatePer1000Minor: patch.viewsRatePer1000Minor !== undefined ? patch.viewsRatePer1000Minor : cur.viewsRatePer1000Minor,
      prices: after?.prices ?? cur.prices,
    });
    if (problem) throw new AdminFormatError(problem);
    const { error } = await db.from("ad_platform_settings").update({ ...settings, updated_by: adminId, updated_at: now }).eq("id", true);
    if (error) throw new AdminFormatError("The database refused that value.");
    recordConfigChange({ actorId: adminId, surface: "ad_pricing", targetId: "ad_platform_settings", action: "everywhere.update", before: { everywhere_enabled: cur.enabled, everywhere_views_rate_per_1000_minor: cur.viewsRatePer1000Minor }, after: settings });
  }
  return loadEverywhereAdmin(db);
}
