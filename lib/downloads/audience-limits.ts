/**
 * Download and batch limits by AUDIENCE and REGION (owner, 2026-12-01: "make way admin can set batch and download
 * limit for signed in or anonymous users separately, and regional users separately").
 *
 * Pure and client-safe (the admin editors import it). The server half is ./audience-limits-server.ts.
 *
 * ── One number per setting, never two ─────────────────────────────────────────
 * The SIGNED-IN (free) base values are the ones that already existed and are still stored where they always were:
 *   · downloads per day  → settings.plan_limits.free.dailyDownloads   (the Download limits tab writes it there)
 *   · batches per day    → settings.multi_link.freeDailyBatches       (the Batch limits tab writes it there)
 *   · sources per batch  → settings.multi_link.freeSourceLimit
 * This record (settings.audience_limits) adds only what did not exist: the ANONYMOUS values and per-COUNTRY overrides.
 * Pro and Business are never affected — they keep their plan limits.
 *
 * Until the admin saves, every value equals today's behaviour: anonymous visitors get 1 download (link or batch) a day,
 * the same batch allowance as signed-in free members, and no country differs.
 */

import { MAX_BATCH_SOURCES } from "./multi-link-config";

export const ANON_DEFAULT_DOWNLOADS = 1;
export const LIMIT_MAX = 100_000;
/** Links per batch: the ONE ceiling the batch API and every admin form share (multi-link-config.ts). */
export const SOURCES_MAX = MAX_BATCH_SOURCES;
export const REGIONS_MAX = 60;

/** A per-country override. `null` = use the base value for that audience. */
export interface RegionLimits {
  /** ISO 3166-1 alpha-2, upper case (e.g. "NG"). */
  country: string;
  anonymousDownloads: number | null;
  signedInDownloads: number | null;
  anonymousBatches: number | null;
  signedInBatches: number | null;
  anonymousSources: number | null;
  signedInSources: number | null;
  /** Weekly download caps for this country (owner 2026-12-01). null = the audience's weekly cap. */
  anonymousWeeklyDownloads: number | null;
  signedInWeeklyDownloads: number | null;
  /** New accounts in this country (owner 2026-12-01: "same for new users"). null = the default new-account number. */
  newAccountDownloads: number | null;
  newAccountWeeklyDownloads: number | null;
}

export interface AudienceLimits {
  /** Downloads (links or batches) an anonymous visitor may start per UTC day before signing in. */
  anonymousDownloads: number;
  /** Batches per day for an anonymous visitor. `null` = same as signed-in free members. */
  anonymousBatches: number | null;
  /** Sources per batch for an anonymous visitor. `null` = same as signed-in free members. */
  anonymousSources: number | null;
  /**
   * WEEKLY download caps for free visitors (owner 2026-12-01: "make a weekly limit for free users"), on top of the
   * daily one — a link or a batch counts as one, the same unit as the day's. null = no weekly limit (today's behaviour).
   */
  anonymousWeeklyDownloads: number | null;
  signedInWeeklyDownloads: number | null;
  /**
   * NEW ACCOUNTS (owner 2026-12-01: "set daily and weekly limit for new users of account age of 7 days below; resetting
   * browser history shouldn't clear it"). A signed-in free member whose ACCOUNT is younger than `newAccountDays` gets
   * these instead of the signed-in numbers (and any country's). The age is the account's creation time on the server and
   * the counters are kept against the account, so nothing on the device can reset either. null = same as signed-in.
   */
  newAccountDays: number;
  newAccountDownloads: number | null;
  newAccountWeeklyDownloads: number | null;
  regions: RegionLimits[];
}

export const DEFAULT_AUDIENCE_LIMITS: AudienceLimits = {
  anonymousDownloads: ANON_DEFAULT_DOWNLOADS,
  anonymousBatches: null,
  anonymousSources: null,
  anonymousWeeklyDownloads: null,
  signedInWeeklyDownloads: null,
  newAccountDays: 7,
  newAccountDownloads: null,
  newAccountWeeklyDownloads: null,
  regions: [],
};

export const NEW_ACCOUNT_DAYS_MAX = 365;

/** The base values that live in the older settings (see the header). */
export interface SignedInBase {
  downloads: number;
  batches: number;
  sources: number;
}

export interface Who {
  signedIn: boolean;
  /** Days since the account was created (server time); null = unknown or signed out. */
  accountAgeDays?: number | null;
  /** Edge country, "" when unknown (an unknown country never matches a region). */
  country: string;
}

export interface EffectiveLimits {
  downloads: number;
  batches: number;
  sources: number;
  /** Downloads per UTC week (Monday start); null = no weekly limit. */
  weeklyDownloads: number | null;
}

function regionFor(cfg: AudienceLimits, country: string): RegionLimits | null {
  const c = country.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return null;
  return cfg.regions.find((r) => r.country === c) ?? null;
}

/** THE rule: what a free (not Pro / Business) visitor gets, by audience and country. Region override first. */
export function effectiveLimits(who: Who, base: SignedInBase, cfg: AudienceLimits = DEFAULT_AUDIENCE_LIMITS): EffectiveLimits {
  const r = regionFor(cfg, who.country);
  if (who.signedIn) {
    const signedIn = {
      downloads: r?.signedInDownloads ?? base.downloads,
      batches: r?.signedInBatches ?? base.batches,
      sources: r?.signedInSources ?? base.sources,
      weeklyDownloads: r?.signedInWeeklyDownloads ?? cfg.signedInWeeklyDownloads,
    };
    // a NEW account's own numbers come first (an empty one keeps the signed-in number)
    const isNew = typeof who.accountAgeDays === "number" && who.accountAgeDays < cfg.newAccountDays;
    if (!isNew) return signedIn;
    // this country's new-account number, else the default new-account number, else the signed-in number
    return {
      ...signedIn,
      downloads: r?.newAccountDownloads ?? cfg.newAccountDownloads ?? signedIn.downloads,
      weeklyDownloads: r?.newAccountWeeklyDownloads ?? cfg.newAccountWeeklyDownloads ?? signedIn.weeklyDownloads,
    };
  }
  const batches = cfg.anonymousBatches ?? base.batches;
  const sources = cfg.anonymousSources ?? base.sources;
  return {
    downloads: r?.anonymousDownloads ?? cfg.anonymousDownloads,
    batches: r?.anonymousBatches ?? batches,
    sources: r?.anonymousSources ?? sources,
    weeklyDownloads: r?.anonymousWeeklyDownloads ?? cfg.anonymousWeeklyDownloads,
  };
}

const whole = (v: unknown, max: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : null);
const optional = (v: unknown, max: number): number | null | undefined => (v === null || v === undefined || v === "" ? null : (whole(v, max) ?? undefined));

export type AudienceCheck = { ok: true; value: AudienceLimits } | { ok: false; errors: string[] };

/** Strict validation (the server refuses anything this refuses; nothing is rounded or clamped). */
export function validateAudienceLimits(input: unknown): AudienceCheck {
  const errors: string[] = [];
  const o = (input ?? {}) as Record<string, unknown>;
  const anonymousDownloads = whole(o.anonymousDownloads, LIMIT_MAX);
  if (anonymousDownloads === null) errors.push(`Anonymous downloads per day must be a whole number from 0 to ${LIMIT_MAX}.`);
  const anonymousBatches = optional(o.anonymousBatches, LIMIT_MAX);
  if (anonymousBatches === undefined) errors.push(`Anonymous batches per day must be empty or a whole number from 0 to ${LIMIT_MAX}.`);
  const anonymousSources = optional(o.anonymousSources, SOURCES_MAX);
  if (anonymousSources === undefined) errors.push(`Anonymous sources per batch must be empty or a whole number from 0 to ${SOURCES_MAX}.`);
  const anonymousWeeklyDownloads = optional(o.anonymousWeeklyDownloads, LIMIT_MAX);
  if (anonymousWeeklyDownloads === undefined) errors.push(`Anonymous downloads per week must be empty or a whole number from 0 to ${LIMIT_MAX}.`);
  const signedInWeeklyDownloads = optional(o.signedInWeeklyDownloads, LIMIT_MAX);
  const newAccountDays = o.newAccountDays === undefined ? DEFAULT_AUDIENCE_LIMITS.newAccountDays : whole(o.newAccountDays, NEW_ACCOUNT_DAYS_MAX);
  if (newAccountDays === null || newAccountDays < 1) errors.push(`New-account age must be a whole number of days from 1 to ${NEW_ACCOUNT_DAYS_MAX}.`);
  const newAccountDownloads = optional(o.newAccountDownloads, LIMIT_MAX);
  if (newAccountDownloads === undefined) errors.push(`New-account downloads per day must be empty or a whole number from 0 to ${LIMIT_MAX}.`);
  const newAccountWeeklyDownloads = optional(o.newAccountWeeklyDownloads, LIMIT_MAX);
  if (newAccountWeeklyDownloads === undefined) errors.push(`New-account downloads per week must be empty or a whole number from 0 to ${LIMIT_MAX}.`);
  if (signedInWeeklyDownloads === undefined) errors.push(`Signed-in downloads per week must be empty or a whole number from 0 to ${LIMIT_MAX}.`);
  const regions: RegionLimits[] = [];
  const list = Array.isArray(o.regions) ? o.regions : o.regions === undefined ? [] : null;
  if (list === null) errors.push("Regions must be a list.");
  else if (list.length > REGIONS_MAX) errors.push(`At most ${REGIONS_MAX} countries.`);
  else {
    const seen = new Set<string>();
    for (const raw of list) {
      const r = (raw ?? {}) as Record<string, unknown>;
      const country = typeof r.country === "string" ? r.country.trim().toUpperCase() : "";
      if (!/^[A-Z]{2}$/.test(country)) {
        errors.push(`"${String(r.country ?? "")}" is not a two-letter country code.`);
        continue;
      }
      if (seen.has(country)) {
        errors.push(`${country} is listed twice.`);
        continue;
      }
      seen.add(country);
      const f = {
        anonymousDownloads: optional(r.anonymousDownloads, LIMIT_MAX),
        signedInDownloads: optional(r.signedInDownloads, LIMIT_MAX),
        anonymousBatches: optional(r.anonymousBatches, LIMIT_MAX),
        signedInBatches: optional(r.signedInBatches, LIMIT_MAX),
        anonymousSources: optional(r.anonymousSources, SOURCES_MAX),
        signedInSources: optional(r.signedInSources, SOURCES_MAX),
        anonymousWeeklyDownloads: optional(r.anonymousWeeklyDownloads, LIMIT_MAX),
        signedInWeeklyDownloads: optional(r.signedInWeeklyDownloads, LIMIT_MAX),
        newAccountDownloads: optional(r.newAccountDownloads, LIMIT_MAX),
        newAccountWeeklyDownloads: optional(r.newAccountWeeklyDownloads, LIMIT_MAX),
      };
      if (Object.values(f).some((v) => v === undefined)) {
        errors.push(`${country}: every value must be empty or a whole number (sources at most ${SOURCES_MAX}).`);
        continue;
      }
      regions.push({ country, ...(f as Omit<RegionLimits, "country">) });
    }
  }
  if (
    errors.length ||
    anonymousDownloads === null ||
    anonymousBatches === undefined ||
    anonymousSources === undefined ||
    anonymousWeeklyDownloads === undefined ||
    signedInWeeklyDownloads === undefined ||
    newAccountDays === null ||
    newAccountDownloads === undefined ||
    newAccountWeeklyDownloads === undefined
  )
    return { ok: false, errors };
  return {
    ok: true,
    value: { anonymousDownloads, anonymousBatches, anonymousSources, anonymousWeeklyDownloads, signedInWeeklyDownloads, newAccountDays, newAccountDownloads, newAccountWeeklyDownloads, regions },
  };
}

/** A stored value (possibly partial, possibly from an older shape) read safely: anything invalid falls back to the default. */
export function readAudienceLimits(stored: unknown): AudienceLimits {
  if (!stored || typeof stored !== "object") return DEFAULT_AUDIENCE_LIMITS;
  const v = validateAudienceLimits({ ...DEFAULT_AUDIENCE_LIMITS, ...(stored as Record<string, unknown>) });
  return v.ok ? v.value : DEFAULT_AUDIENCE_LIMITS;
}
