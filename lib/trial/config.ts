import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { mergeProTrialConfig, PRO_TRIAL_CONFIG_DEFAULTS, validateProTrialConfig, type ProTrialConfig } from "./config-rules";

/**
 * The Pro free trial's stored configuration (`settings` row `pro_trial`) — read and written ONLY here, server-side
 * (Phase 4B). Every save is validated in full, audited in config_audit_log (before and after), and a duration change
 * re-dates every running trial in the same request through public.set_pro_trial_duration (owner D1).
 *
 * A stored configuration that no longer validates is never trusted: it reads as the defaults with the trial OFF, so a
 * bad row can never start a checkout at an unchecked fee.
 */
export const PRO_TRIAL_SETTINGS_KEY = "pro_trial";
const TTL_MS = 15_000;
let cache: { at: number; value: ProTrialConfig } | null = null;

export async function getProTrialConfig(): Promise<ProTrialConfig> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  let value: ProTrialConfig = { ...PRO_TRIAL_CONFIG_DEFAULTS, markets: [...PRO_TRIAL_CONFIG_DEFAULTS.markets], notify: { ...PRO_TRIAL_CONFIG_DEFAULTS.notify } };
  try {
    const { data, error } = await createAdminClient().from("settings").select("value").eq("key", PRO_TRIAL_SETTINGS_KEY).maybeSingle();
    if (!error) {
      const check = validateProTrialConfig(mergeProTrialConfig(data?.value ?? null));
      if (check.ok) value = check.config;
      else console.error("[trial/config] stored configuration is invalid - the trial reads as OFF", { errors: check.errors.length });
    }
  } catch {
    /* unreadable settings: the defaults, with the trial off */
  }
  cache = { at: Date.now(), value };
  return value;
}

export type SaveProTrialConfig = { ok: true; config: ProTrialConfig; movedTrials: number } | { ok: false; status: number; errors: string[] };

/**
 * Save a change from the admin tab. `patch` is untrusted input: merged onto the stored row and validated as a whole.
 * Caller must have passed the sensitive-admin gate (fresh password) — payment settings (Phase 4A §11).
 */
export async function saveProTrialConfig(patch: unknown, actorId: string): Promise<SaveProTrialConfig> {
  const db = createAdminClient();
  const { data: row, error: readError } = await db.from("settings").select("value").eq("key", PRO_TRIAL_SETTINGS_KEY).maybeSingle();
  if (readError) return { ok: false, status: 503, errors: ["Couldn't read the current settings. Nothing changed."] };
  const before = (row?.value ?? null) as Record<string, unknown> | null;
  const check = validateProTrialConfig(mergeProTrialConfig(before, patch));
  if (!check.ok) return { ok: false, status: 400, errors: check.errors };
  const next = check.config;
  const { error: writeError } = await db.from("settings").upsert({ key: PRO_TRIAL_SETTINGS_KEY, value: next }, { onConflict: "key" });
  if (writeError) return { ok: false, status: 503, errors: ["Couldn't save the settings. Nothing changed."] };
  cache = null;

  // D1: a new duration applies to running trials now (never before a consented date or within 24 h of this change)
  let movedTrials = 0;
  const prevDays = typeof before?.durationDays === "number" ? before.durationDays : PRO_TRIAL_CONFIG_DEFAULTS.durationDays;
  if (next.durationDays !== prevDays) {
    const { data: moved, error } = await db.rpc("set_pro_trial_duration", { p_days: next.durationDays, p_changed_at: new Date().toISOString() });
    if (error) {
      console.error("[trial/config] running trials not re-dated", { code: error.code });
      return { ok: false, status: 503, errors: ["The duration was saved but running trials could not be re-dated. Save again to retry."] };
    }
    movedTrials = Number((moved as { moved?: number } | null)?.moved ?? 0);
  }

  // every change audited (before and after — enough to see the diff and to roll back)
  const { error: auditError } = await db.from("config_audit_log").insert({ actor_id: actorId, surface: "pro_trial", target_id: PRO_TRIAL_SETTINGS_KEY, action: "update", before, after: next });
  if (auditError) console.error("[trial/config] audit row not written", { code: auditError.code });
  return { ok: true, config: next, movedTrials };
}

/** For tests: forget the cached configuration. */
export function resetProTrialConfigCache(): void {
  cache = null;
}
