import "server-only";

import { getPlanLimits, setPlanLimits } from "@/lib/monetization/plan";
import { createAdminClient } from "@/lib/supabase/admin";

import { effectiveLimits, type AudienceLimits, type EffectiveLimits, type Who } from "./audience-limits";
import { clearAudienceLimitsCache, getAudienceLimits } from "./audience-limits-store";
import { getMultiLinkSettings, setMultiLinkSettings } from "./multi-link";

export * from "./audience-limits";
export { getAudienceLimits } from "./audience-limits-store";

/** What a FREE visitor (anonymous or signed-in, in their country) gets today. Pro / Business never come here. */
export async function freeLimitsFor(who: Who): Promise<EffectiveLimits> {
  const [cfg, plans, ml] = await Promise.all([getAudienceLimits(), getPlanLimits(), getMultiLinkSettings()]);
  return effectiveLimits(who, { downloads: plans.free.dailyDownloads, batches: ml.freeDailyBatches, sources: ml.freeSourceLimit }, cfg);
}

export interface AudienceLimitsView extends AudienceLimits {
  signedInDownloads: number;
  signedInBatches: number;
  signedInSources: number;
}

/** Everything the two admin tabs show: this record plus the signed-in base values from their existing homes. */
export async function getAudienceLimitsView(): Promise<AudienceLimitsView> {
  clearAudienceLimitsCache();
  const [cfg, plans, ml] = await Promise.all([getAudienceLimits(), getPlanLimits(), getMultiLinkSettings()]);
  return { ...cfg, signedInDownloads: plans.free.dailyDownloads, signedInBatches: ml.freeDailyBatches, signedInSources: ml.freeSourceLimit };
}

/**
 * Save. The record itself, and — when given — the signed-in base values into their existing homes, so the Plan limits
 * and Batch settings forms and these tabs always show the same number.
 */
export async function saveAudienceLimits(value: AudienceLimits, base: { signedInDownloads?: number; signedInBatches?: number; signedInSources?: number }, actorId: string): Promise<void> {
  const db = createAdminClient();
  const { data: before } = await db.from("settings").select("value").eq("key", "audience_limits").maybeSingle();
  const { error } = await db.from("settings").upsert({ key: "audience_limits", value }, { onConflict: "key" });
  if (error) throw new Error("save failed");
  if (base.signedInDownloads !== undefined) {
    const plans = await getPlanLimits();
    const editable = (p: "free" | "pro" | "business") => ({ dailyDownloads: plans[p].dailyDownloads, apiDailyLimit: plans[p].apiDailyLimit });
    await setPlanLimits({ free: { ...editable("free"), dailyDownloads: base.signedInDownloads }, pro: editable("pro"), business: editable("business") });
  }
  if (base.signedInBatches !== undefined || base.signedInSources !== undefined) {
    const ml = await getMultiLinkSettings();
    await setMultiLinkSettings({ ...ml, freeDailyBatches: base.signedInBatches ?? ml.freeDailyBatches, freeSourceLimit: base.signedInSources ?? ml.freeSourceLimit });
  }
  clearAudienceLimitsCache();
  // audit, never on the save path
  void db
    .from("config_audit_log")
    .insert({ actor_id: actorId, surface: "audience_limits", target_id: "audience_limits", action: "update", before: before?.value ?? null, after: { ...value, ...base } })
    .then(
      () => undefined,
      () => undefined,
    );
}
