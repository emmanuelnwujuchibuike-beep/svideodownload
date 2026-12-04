/**
 * The browser half of "ads follow what a visitor saves" (lib/ads-platform/interests.ts has the why): this device's
 * profile and the matching. Deliberately WITHOUT the keyword tables — those stay with the classifiers (the server, which
 * tags each ad, and the save recorder, loaded lazily), so no page carries them in its first load.
 */

/** Topic names are plain strings here; lib/ads-platform/interests.ts owns the list. */
export type InterestProfile = Record<string, number>;

/* ─────────────────────────────── the device's profile ─────────────────────────────── */

export const INTERESTS_KEY = "frenz.interests.v1";
/** a save's weight halves every 14 days */
export const INTEREST_HALF_LIFE_DAYS = 14;
/** the share of picks a full-screen moment gives to ads matching the visitor's interests (the rest keep everyone's turn) */
export const MATCH_SHARE = 0.6;

interface Stored {
  v: 1;
  at: number;
  t: InterestProfile;
}

function decay(p: InterestProfile, fromMs: number, toMs: number): InterestProfile {
  const days = Math.max(0, toMs - fromMs) / 86_400_000;
  const k = Math.pow(0.5, days / INTEREST_HALF_LIFE_DAYS);
  const out: InterestProfile = {};
  for (const t of Object.keys(p)) {
    const v = (p[t] ?? 0) * k;
    if (v >= 0.05) out[t] = Math.round(v * 1000) / 1000;
  }
  return out;
}

function readStored(): Stored | null {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(INTERESTS_KEY);
    const v = raw ? (JSON.parse(raw) as Stored) : null;
    return v && v.v === 1 && typeof v.at === "number" && v.t && typeof v.t === "object" ? v : null;
  } catch {
    return null;
  }
}

/** This device's interests now (decayed to this moment). Empty when nothing was saved, or storage is off. */
export function readInterests(now: number = Date.now()): InterestProfile {
  const s = readStored();
  return s ? decay(s.t, s.at, now) : {};
}

/* ─────────────────────────────── using it ─────────────────────────────── */

/** How well an ad fits a profile: the profile's weight on each of the ad's topics. 0 = no match. */
export function interestScore(ad: { tp?: readonly string[] | null }, profile: InterestProfile): number {
  if (!ad.tp?.length) return 0;
  let s = 0;
  for (const t of ad.tp) s += profile[t] ?? 0;
  return s;
}

/** The same ads, matching ones first (best match first), the rest in their own order. Nothing is removed. */
export function byInterest<T extends { tp?: readonly string[] | null }>(ads: readonly T[], profile: InterestProfile): T[] {
  if (!Object.keys(profile).length) return [...ads];
  return ads
    .map((ad, i) => ({ ad, i, s: interestScore(ad, profile) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.ad);
}

/**
 * Which ads a one-at-a-time moment should choose from this time: the matching ones `MATCH_SHARE` of the time (when there
 * are any, and when there are also others), else the whole pool. The caller's no-repeat rotation then picks inside it.
 */
export function interestPool<T extends { tp?: readonly string[] | null }>(ads: readonly T[], profile: InterestProfile, random: () => number = Math.random): readonly T[] {
  const matching = ads.filter((a) => interestScore(a, profile) > 0);
  if (!matching.length || matching.length === ads.length) return ads;
  return random() < MATCH_SHARE ? matching : ads;
}
