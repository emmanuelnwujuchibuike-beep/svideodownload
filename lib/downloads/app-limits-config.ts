/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE APP'S OWN SAVE LIMITS (owner 2026-12-19) — the PURE half
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * "Remember the reward ad and all ad for free users on the app, and is applied to limit per month, and set in admin
 * dashboard where I can set limit for app and website separately … App should never allow users download without
 * sign in."
 *
 *   - Free members save in the app up to `freeMonthlySaves` per UTC calendar month, counted for the account AND the
 *     phone together (0359's counting, now per month). Used up → blocked until the 1st, with Upgrade to Pro (never on
 *     iPhone, where the app sells nothing outside Apple).
 *   - Before a free save, a reward ad (`rewardAdRequired`): Google AdMob first (the unit ids here), then a Frenz
 *     ad-platform video campaign (`campaignFallback`), and when neither has an ad, the save goes through without one.
 *   - Pro and Business are never limited here or shown these ads; their plan's own daily cap still applies.
 *   - These are the APP's numbers. The website's limits (plan_limits, audience_limits) are separate and unchanged.
 *
 * No server imports: the admin editor reads this too.
 */

export interface AppLimitSettings {
  /** Saves a free member may make in the app each calendar month (UTC). 0 = none. */
  freeMonthlySaves: number;
  /** A reward ad before every free save in the app. */
  rewardAdRequired: boolean;
  /** AdMob rewarded ad unit ids ("ca-app-pub-…/…"). Empty = AdMob off on that platform. */
  admobIosRewardedUnit: string;
  admobAndroidRewardedUnit: string;
  /**
   * Only AdMob's server-side verification (its callback to /api/admob/ssv) grants an AdMob reward. Off: the app's own
   * "reward earned" report is accepted once the ad has run its minimum time — turn this on once SSV is set up in AdMob.
   */
  requireAdmobSsv: boolean;
  /** When AdMob has no ad, play a Frenz ad-platform video campaign instead. */
  campaignFallback: boolean;
  /** How long a Frenz campaign video must play before the reward is granted (seconds). */
  campaignMinSeconds: number;
}

export const DEFAULT_APP_LIMITS: AppLimitSettings = {
  freeMonthlySaves: 5,
  rewardAdRequired: true,
  admobIosRewardedUnit: "",
  admobAndroidRewardedUnit: "",
  requireAdmobSsv: false,
  campaignFallback: true,
  campaignMinSeconds: 15,
};

export const MAX_MONTHLY_SAVES = 10_000;
const ADMOB_UNIT = /^ca-app-pub-\d{10,20}\/\d{6,14}$/;

const int = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt;
};
const unit = (v: unknown) => (typeof v === "string" && ADMOB_UNIT.test(v.trim()) ? v.trim() : "");
const bool = (v: unknown, dflt: boolean) => (typeof v === "boolean" ? v : dflt);

/** Anything stored or sent → valid settings. A bad AdMob id becomes "" (off), never a broken ad request. */
export function sanitizeAppLimits(input: unknown): AppLimitSettings {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const d = DEFAULT_APP_LIMITS;
  return {
    freeMonthlySaves: int(o.freeMonthlySaves, 0, MAX_MONTHLY_SAVES, d.freeMonthlySaves),
    rewardAdRequired: bool(o.rewardAdRequired, d.rewardAdRequired),
    admobIosRewardedUnit: "admobIosRewardedUnit" in o ? unit(o.admobIosRewardedUnit) : d.admobIosRewardedUnit,
    admobAndroidRewardedUnit: "admobAndroidRewardedUnit" in o ? unit(o.admobAndroidRewardedUnit) : d.admobAndroidRewardedUnit,
    requireAdmobSsv: bool(o.requireAdmobSsv, d.requireAdmobSsv),
    campaignFallback: bool(o.campaignFallback, d.campaignFallback),
    campaignMinSeconds: int(o.campaignMinSeconds, 5, 60, d.campaignMinSeconds),
  };
}

/** Is this an AdMob rewarded unit id? (The admin form says so before saving.) */
export function isAdmobUnit(v: string): boolean {
  return ADMOB_UNIT.test(v.trim());
}

/** The counting month, "2026-12" (UTC). */
export function monthKey(at: Date = new Date()): string {
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** When this month's saves come back: the 1st of next month, 00:00 UTC. */
export function nextMonthStart(at: Date = new Date()): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
}

/** The platform's AdMob unit, from the X-Client the app sends ("ios" / "android"). */
export function admobUnitFor(s: AppLimitSettings, client: string | null): string | null {
  const u = client === "ios" ? s.admobIosRewardedUnit : client === "android" ? s.admobAndroidRewardedUnit : "";
  return u || null;
}
