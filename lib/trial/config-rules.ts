/**
 * The Pro free trial's configuration rules (Phase 4B, owner-approved 2026-11-30) — pure, no I/O, so the server and
 * its tests share one definition. Stored in `settings` under key `pro_trial` (lib/trial/config.ts reads and writes it).
 *
 * Every value is validated, never coerced: an invalid duration, fee, rate or market is REFUSED with a reason, never
 * rounded or clamped into something the admin did not type (owner D3).
 */
import { PRO_TRIAL_DEFAULT_DAYS, PRO_TRIAL_FEE_DEFAULTS, PRO_TRIAL_MAX_DAYS, PRO_TRIAL_MIN_DAYS, trialFeeRefusalText, validateTrialFee, type TrialMoney } from "./pro-trial";

/** The admin notifications the trial can send (owner brief §5). Each can be switched off in the Pro free trial tab. */
export const PRO_TRIAL_NOTIFY_KINDS = [
  "activated",
  "verification_failed",
  "cancelled",
  "expired",
  "converted",
  "conversion_failed",
  "renewal_failed",
  "suspicious",
  "chargeback",
] as const;
export type ProTrialNotifyKind = (typeof PRO_TRIAL_NOTIFY_KINDS)[number];

/**
 * Where the trial is offered (owner 2026-12-01: "free trial is only for Nigeria or set by admin"): Nigeria by default, or
 * exactly the countries the admin sets in Admin → Pro free trial. Never the Paystack country list. Any real two-letter
 * country code may be set; the card-check fee is charged in naira wherever the trial is offered.
 */
export const SUPPORTED_TRIAL_MARKETS = ["NG"] as const;
export const TRIAL_MARKETS_MAX = 60;

/**
 * Alert-only suspicious-activity thresholds (owner D6). They never block, ban or reject anybody.
 */
export const SUSPICIOUS_TRIAL_RULES = Object.freeze({
  /** this many failed or non-reusable attempts on one account… */
  accountFailures: 3,
  /** …within this many hours */
  accountWindowHours: 24,
  /** the same card signature on this many different accounts… */
  cardAccounts: 3,
  /** …within this many days */
  cardWindowDays: 7,
});

/**
 * The OWNER-ONLY live pilot (Phase 4C revised, owner-approved 2026-12-01). Independent of `enabled` (which stays false
 * for everybody): when `pilot.enabled` is on, ONLY the listed account ids — authenticated user ids, never emails — may
 * start a trial. Switching `pilot.enabled` off stops new attempts at once (the shutdown switch).
 */
export interface ProTrialPilot {
  enabled: boolean;
  userIds: string[];
}
export const PRO_TRIAL_PILOT_MAX_USERS = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Owner 2026-12-01: the trial is for MEMBERS — the admin switch "Offer the trial to everyone" turns it on. No code lock. */
export const PRO_TRIAL_GLOBAL_ENABLE_LOCKED = false;

export interface ProTrialConfig {
  enabled: boolean;
  durationDays: number;
  feeUsdCents: number;
  ngnPerUsd: number;
  markets: string[];
  notify: Record<ProTrialNotifyKind, boolean>;
  pilot: ProTrialPilot;
}

/** Who may use the trial right now: everybody (global, locked off), the pilot allowlist, or nobody. Server-side only. */
export function trialAccessFor(userId: string | null | undefined, config: Pick<ProTrialConfig, "enabled" | "pilot">): "global" | "pilot" | null {
  if (!userId) return null;
  if (config.enabled && !PRO_TRIAL_GLOBAL_ENABLE_LOCKED) return "global";
  if (config.pilot.enabled && config.pilot.userIds.includes(userId)) return "pilot";
  return null;
}

/** Off by default (owner): nothing is offered until an admin switches it on. */
export const PRO_TRIAL_CONFIG_DEFAULTS: Readonly<ProTrialConfig> = Object.freeze({
  enabled: false,
  durationDays: PRO_TRIAL_DEFAULT_DAYS,
  feeUsdCents: PRO_TRIAL_FEE_DEFAULTS.feeUsdCents,
  ngnPerUsd: PRO_TRIAL_FEE_DEFAULTS.ngnPerUsd,
  markets: ["NG"],
  notify: Object.fromEntries(PRO_TRIAL_NOTIFY_KINDS.map((k) => [k, true])) as Record<ProTrialNotifyKind, boolean>,
  pilot: Object.freeze({ enabled: false, userIds: [] as string[] }),
});

export type ProTrialConfigCheck = { ok: true; config: ProTrialConfig; fee: TrialMoney; feeShown: TrialMoney } | { ok: false; errors: string[] };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Validate a COMPLETE configuration (merge a patch onto the stored one first). Strict: wrong types are errors, not
 * defaults. The fee is checked with the same rule the sheet and the checkout use (whole cents, whole kobo, ≥ ₦50).
 */
export function validateProTrialConfig(raw: unknown): ProTrialConfigCheck {
  const errors: string[] = [];
  if (!isRecord(raw)) return { ok: false, errors: ["The configuration must be an object."] };
  const { enabled, durationDays, feeUsdCents, ngnPerUsd, markets, notify, pilot } = raw;
  if (typeof enabled !== "boolean") errors.push("enabled must be true or false.");
  else if (enabled && PRO_TRIAL_GLOBAL_ENABLE_LOCKED) errors.push("The trial cannot be switched on for everyone yet (owner-only pilot phase). Use the pilot.");
  let pilotValue: ProTrialPilot | null = null;
  if (!isRecord(pilot) || typeof pilot.enabled !== "boolean" || !Array.isArray(pilot.userIds) || pilot.userIds.some((u) => typeof u !== "string")) {
    errors.push("pilot must be { enabled: true|false, userIds: [account ids] }.");
  } else {
    const ids = (pilot.userIds as string[]).map((u) => u.trim().toLowerCase());
    if (ids.some((u) => !UUID.test(u))) errors.push("Pilot accounts must be account ids (UUIDs), not emails or handles.");
    if (new Set(ids).size !== ids.length) errors.push("A pilot account is listed twice.");
    if (ids.length > PRO_TRIAL_PILOT_MAX_USERS) errors.push(`At most ${PRO_TRIAL_PILOT_MAX_USERS} pilot accounts.`);
    if (pilot.enabled && ids.length === 0) errors.push("Add the pilot account before switching the pilot on.");
    pilotValue = { enabled: pilot.enabled, userIds: ids };
  }
  if (typeof durationDays !== "number" || !Number.isInteger(durationDays) || durationDays < PRO_TRIAL_MIN_DAYS || durationDays > PRO_TRIAL_MAX_DAYS) {
    errors.push(`The duration must be a whole number of days from ${PRO_TRIAL_MIN_DAYS} to ${PRO_TRIAL_MAX_DAYS}.`);
  }
  let fee: TrialMoney | null = null;
  let feeShown: TrialMoney | null = null;
  if (typeof feeUsdCents !== "number" || typeof ngnPerUsd !== "number") {
    errors.push("The fee (US cents) and the rate (₦ per US dollar) must be numbers.");
  } else {
    const f = validateTrialFee({ feeUsdCents, ngnPerUsd });
    if (f.ok) {
      fee = f.fee;
      feeShown = f.feeShown;
    } else errors.push(trialFeeRefusalText(f.reason));
  }
  if (!Array.isArray(markets) || markets.some((m) => typeof m !== "string")) errors.push("markets must be a list of country codes.");
  else {
    const bad = markets.filter((m) => !/^[A-Z]{2}$/.test(m));
    if (bad.length) errors.push(`Not a two-letter country code: ${bad.join(", ")}.`);
    if (markets.length === 0) errors.push("Choose at least one country for the trial.");
    if (markets.length > TRIAL_MARKETS_MAX) errors.push(`At most ${TRIAL_MARKETS_MAX} countries.`);
    if (new Set(markets).size !== markets.length) errors.push("A country is listed twice.");
  }
  if (!isRecord(notify)) errors.push("notify must be an object of switches.");
  else {
    for (const k of PRO_TRIAL_NOTIFY_KINDS) if (typeof notify[k] !== "boolean") errors.push(`notify.${k} must be true or false.`);
    const extra = Object.keys(notify).filter((k) => !(PRO_TRIAL_NOTIFY_KINDS as readonly string[]).includes(k));
    if (extra.length) errors.push(`Unknown notification switch: ${extra.join(", ")}.`);
  }
  if (errors.length || !fee || !feeShown || !pilotValue) return { ok: false, errors: errors.length ? errors : ["Invalid configuration."] };
  return {
    ok: true,
    config: { enabled: enabled as boolean, durationDays: durationDays as number, feeUsdCents: feeUsdCents as number, ngnPerUsd: ngnPerUsd as number, markets: [...(markets as string[])], notify: { ...(notify as Record<ProTrialNotifyKind, boolean>) }, pilot: pilotValue },
    fee,
    feeShown,
  };
}

/** The stored row merged onto the defaults (a missing key takes its default; a PRESENT key must be valid). */
export function mergeProTrialConfig(stored: unknown, patch?: unknown): Record<string, unknown> {
  const base: Record<string, unknown> = { ...PRO_TRIAL_CONFIG_DEFAULTS, notify: { ...PRO_TRIAL_CONFIG_DEFAULTS.notify }, pilot: { ...PRO_TRIAL_CONFIG_DEFAULTS.pilot, userIds: [] } };
  for (const layer of [stored, patch]) {
    if (!isRecord(layer)) continue;
    for (const [k, v] of Object.entries(layer)) {
      if (k === "notify" && isRecord(v) && isRecord(base.notify)) base.notify = { ...base.notify, ...v };
      else if (k === "pilot" && isRecord(v) && isRecord(base.pilot)) base.pilot = { ...base.pilot, ...v };
      else base[k] = v;
    }
  }
  return base;
}
