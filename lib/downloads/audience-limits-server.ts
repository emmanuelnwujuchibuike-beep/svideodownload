import "server-only";

import { createHash } from "node:crypto";

import { getPlanLimits, setPlanLimits } from "@/lib/monetization/plan";
import { guestStore } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

import { effectiveLimits, type AudienceLimits, type EffectiveLimits, type Who } from "./audience-limits";
import { clearAudienceLimitsCache, getAudienceLimits } from "./audience-limits-store";
import { getMultiLinkSettings, setMultiLinkSettings } from "./multi-link";

export * from "./audience-limits";
export { getAudienceLimits } from "./audience-limits-store";

/*
  How old an ACCOUNT is (owner 2026-12-01: new accounts under N days get their own limits; "resetting browser history
  shouldn't clear it"). Read from the account's creation time on the auth server — nothing on the device is involved —
  and remembered for 10 minutes per instance. Unknown (a failed read) = treated as an established account (fail open).
*/
const ages = new Map<string, { at: number; days: number | null }>();

export async function accountAgeDays(userId: string): Promise<number | null> {
  const hit = ages.get(userId);
  if (hit && Date.now() - hit.at < 600_000) return hit.days;
  let days: number | null = null;
  try {
    const { data } = await createAdminClient().auth.admin.getUserById(userId);
    const created = data.user?.created_at ? Date.parse(data.user.created_at) : NaN;
    days = Number.isFinite(created) ? Math.max(0, (Date.now() - created) / 86_400_000) : null;
  } catch {
    days = null;
  }
  if (ages.size > 5_000) ages.clear();
  ages.set(userId, { at: Date.now(), days });
  return days;
}

/*
  ONE "new account" per PHONE (owner 2026-12-01: "users who created multiple accounts with one device, the second account
  should not follow the new account limit"). The first account seen downloading on a phone owns that phone's new-account
  status, by its device id AND its hardware fingerprint (which survives clearing the browser), kept for 180 days. Any
  other account on the same phone is treated as an established account. A request with neither signal (our app always
  sends both) gets no new-account treatment — stripping them never helps.
*/
const DEVICE_OWNER_TTL = 60 * 60 * 24 * 180;

export async function firstAccountOnDevice(userId: string, device: string | null, fingerprint: string | null): Promise<boolean> {
  const keys: string[] = [];
  if (device) keys.push(`dev:${device}`);
  if (fingerprint) keys.push(`fp:${createHash("sha256").update(fingerprint).digest("base64url").slice(0, 24)}`);
  if (!keys.length) return false;
  if (!guestStore) return true; // no counter backend: age alone (fail open, like every other limit here)
  try {
    let first = true;
    for (const k of keys) {
      const owner = await guestStore.claim(`svd:acct-device:${k}`, userId, DEVICE_OWNER_TTL);
      if (owner && owner !== userId) first = false;
    }
    return first;
  } catch {
    return true;
  }
}

/** What a FREE visitor (anonymous or signed-in, in their country, new account or not) gets today. Pro / Business never come here. */
export async function freeLimitsFor(who: Who & { userId?: string | null; device?: { id: string | null; fingerprint: string | null } }): Promise<EffectiveLimits> {
  const [cfg, plans, ml] = await Promise.all([getAudienceLimits(), getPlanLimits(), getMultiLinkSettings()]);
  // the account's age is read only when new-account limits are actually set — no lookup otherwise
  const newRules = cfg.newAccountDownloads !== null || cfg.newAccountWeeklyDownloads !== null || cfg.regions.some((r) => r.newAccountDownloads !== null || r.newAccountWeeklyDownloads !== null);
  let accountAge = who.signedIn && who.userId && newRules ? await accountAgeDays(who.userId) : null;
  // a young account counts as NEW only if it is the first account on this phone (checked when the request names the phone)
  if (accountAge !== null && accountAge < cfg.newAccountDays && who.device && !(await firstAccountOnDevice(who.userId!, who.device.id, who.device.fingerprint))) accountAge = null;
  return effectiveLimits({ ...who, accountAgeDays: accountAge }, { downloads: plans.free.dailyDownloads, batches: ml.freeDailyBatches, sources: ml.freeSourceLimit }, cfg);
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
