/**
 * Where signed-in members come from (owner, 2026-11-28: "where signed in users are from by country, showing percentage
 * of the highest to lowest, and show the period of which country has the highest").
 *
 * Pure and client-safe: the admin panel shares the current window from the roster it already has, and the weekly
 * history (migration 0330, `admin_member_countries`) is shaped here on the server. Real counts only — a member with
 * no recorded country is counted as "Unknown", never guessed.
 */

export interface CountryShare {
  /** ISO 3166-1 alpha-2, upper case, or "??" when the edge recorded none */
  country: string;
  members: number;
  /** of all members counted in the same period, 0–100, one decimal */
  pct: number;
}

export interface CountryWeek {
  /** 0 = the last 7 days, 1 = the 7 days before that, … */
  weeksAgo: number;
  /** ISO start and end of the period */
  from: string;
  to: string;
  /** members counted across countries (a member seen in two countries that week counts in both) */
  total: number;
  /** highest first */
  countries: CountryShare[];
}

export const UNKNOWN_COUNTRY = "??";

/** Shares, highest first; ties by country code so the order never flickers between refreshes. */
export function shareRows(counts: Map<string, number>): CountryShare[] {
  let total = 0;
  for (const n of counts.values()) total += n;
  if (total === 0) return [];
  return [...counts.entries()]
    .filter(([, n]) => n > 0)
    .map(([country, members]) => ({ country, members, pct: Math.round((members / total) * 1000) / 10 }))
    .sort((a, b) => b.members - a.members || a.country.localeCompare(b.country));
}

/** The current window's split, from the roster's last-known country per member. */
export function countryShares(users: ReadonlyArray<{ country: string | null }>): CountryShare[] {
  const counts = new Map<string, number>();
  for (const u of users) {
    const c = u.country && /^[A-Za-z]{2}$/.test(u.country) ? u.country.toUpperCase() : UNKNOWN_COUNTRY;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return shareRows(counts);
}

/** Rows from `admin_member_countries` → one entry per period, newest first, empty periods kept (an honest zero). */
export function buildCountryWeeks(rows: ReadonlyArray<{ weeks_ago: number; country: string; members: number | string }>, weeks: number, now = Date.now()): CountryWeek[] {
  const byWeek = new Map<number, Map<string, number>>();
  for (const r of rows) {
    const w = Number(r.weeks_ago);
    if (!Number.isInteger(w) || w < 0 || w >= weeks) continue;
    const m = byWeek.get(w) ?? new Map<string, number>();
    m.set(String(r.country).toUpperCase(), (m.get(String(r.country).toUpperCase()) ?? 0) + Number(r.members));
    byWeek.set(w, m);
  }
  const week = 7 * 86_400_000;
  return Array.from({ length: weeks }, (_, w) => {
    const countries = shareRows(byWeek.get(w) ?? new Map());
    return {
      weeksAgo: w,
      from: new Date(now - (w + 1) * week).toISOString(),
      to: new Date(now - w * week).toISOString(),
      total: countries.reduce((s, c) => s + c.members, 0),
      countries,
    };
  });
}
