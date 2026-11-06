import { priceFor, type AdCatalog } from "./offer";

/**
 * What the public Advertise page says about money and audience (owner, 2026-11-06). Pure, so a test holds it to the truth:
 * every price comes from the live catalog, and an audience figure too small to show well is hidden, never rounded up.
 */

/** "$4.00" — USD cents, the only currency on our pages. */
export const usdc = (cents: number) => `$${(Math.round(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A per-day price, rounded UP to the cent, so "from $1.34/day" is never lower than any real package works out at. */
export const perDayCents = (totalCents: number, days: number) => Math.ceil(totalCents / Math.max(1, days));

/** The package lengths the page uses as example budgets, when they are on sale. Prices stay packages (owner's choice). */
export const EXAMPLE_DAYS = [2, 7, 30] as const;

export interface PriceRow {
  code: string;
  name: string;
  /** the lowest per-day price across this slot's packages */
  fromPerDayCents: number;
  /** one per example length: the package total, or null when this slot doesn't sell that length */
  budgets: { days: number; totalCents: number | null }[];
}

export interface PriceSheet {
  /** only the lengths at least one slot sells */
  days: number[];
  rows: PriceRow[];
  /** the lowest per-day price of any package, or null when nothing is priced */
  fromPerDayCents: number | null;
}

export function priceSheet(cat: AdCatalog | null): PriceSheet {
  const empty: PriceSheet = { days: [], rows: [], fromPerDayCents: null };
  if (!cat || !cat.settings.ads_enabled || cat.settings.display_currency !== "USD") return empty;
  const formats = new Set(cat.formats.map((f) => f.code));
  const rows: PriceRow[] = [];
  for (const p of cat.placements) {
    if (!formats.has(p.format_code)) continue;
    const priced = cat.durations.map((d) => ({ days: d.days, total: priceFor(cat, p.code, d.id) })).filter((x): x is { days: number; total: number } => x.total !== null && x.days > 0);
    if (!priced.length) continue;
    rows.push({
      code: p.code,
      name: p.name,
      fromPerDayCents: Math.min(...priced.map((x) => perDayCents(x.total, x.days))),
      budgets: EXAMPLE_DAYS.map((days) => ({ days, totalCents: priced.find((x) => x.days === days)?.total ?? null })),
    });
  }
  rows.sort((a, b) => a.fromPerDayCents - b.fromPerDayCents || a.name.localeCompare(b.name));
  return {
    days: EXAMPLE_DAYS.filter((d) => rows.some((r) => r.budgets.some((b) => b.days === d && b.totalCents !== null))),
    rows,
    fromPerDayCents: rows.length ? Math.min(...rows.map((r) => r.fromPerDayCents)) : null,
  };
}

/**
 * The trial's promise, only as far as the money really goes. "Your first 2 days are free." is said only when the credit
 * covers the 2-day package being talked about. Otherwise it states the amount.
 */
export function trialLine(creditCents: number, twoDayPriceCents: number | null): string | null {
  if (creditCents <= 0) return null;
  if (twoDayPriceCents !== null && twoDayPriceCents <= creditCents) return "Your first 2 days are free.";
  return `Your first ${usdc(creditCents)} is free.`;
}

/** The cheapest 2-day package on sale: the one the page-level promise is measured against. */
export function cheapestTwoDays(sheet: PriceSheet): number | null {
  const prices = sheet.rows.flatMap((r) => r.budgets.filter((b) => b.days === 2 && b.totalCents !== null).map((b) => b.totalCents as number));
  return prices.length ? Math.min(...prices) : null;
}

/* ─────────────────────────────── audience ─────────────────────────────── */

export interface AudienceRow {
  active_visitors_30d: number;
  views_30d: number;
  views_daily: number;
  location_views: number;
  countries: { code: string; views: number }[];
  cities: { country: string; region: string | null; city: string; views: number }[];
  computed_at: string;
}

export interface PublicAudience {
  /** null = too small to show */
  activeVisitors: number | null;
  dailyViews: number | null;
  monthlyViews: number | null;
  /** share of located page views, 0–100. Empty until there is enough real location data. */
  topCountries: { code: string; share: number }[];
  topCities: { country: string; city: string; share: number }[];
  /** for the reach estimate: every location with enough views, with its share. */
  countries: { code: string; share: number }[];
  cities: { country: string; region: string | null; city: string; share: number }[];
  /** enough located views to estimate reach by location */
  located: boolean;
}

export const MIN_ACTIVE_VISITORS = 1000;
export const MIN_DAILY_VIEWS = 200;
export const MIN_MONTHLY_VIEWS = 5000;
/** Located views before any location is shown: fewer than this and one busy visitor could top the list. */
export const MIN_LOCATION_VIEWS = 300;
/** Views one place needs before it is named. */
export const MIN_PLACE_VIEWS = 20;

export function publicAudience(row: AudienceRow | null): PublicAudience {
  const out: PublicAudience = { activeVisitors: null, dailyViews: null, monthlyViews: null, topCountries: [], topCities: [], countries: [], cities: [], located: false };
  if (!row) return out;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
  if (n(row.active_visitors_30d) >= MIN_ACTIVE_VISITORS) out.activeVisitors = n(row.active_visitors_30d);
  if (n(row.views_daily) >= MIN_DAILY_VIEWS) out.dailyViews = n(row.views_daily);
  if (n(row.views_30d) >= MIN_MONTHLY_VIEWS) out.monthlyViews = n(row.views_30d);
  const total = n(row.location_views);
  if (total < MIN_LOCATION_VIEWS) return out;
  out.located = true;
  const share = (views: number) => Math.round((views / total) * 1000) / 10;
  out.countries = (row.countries ?? []).filter((c) => n(c.views) >= MIN_PLACE_VIEWS).map((c) => ({ code: c.code, share: share(n(c.views)) }));
  out.cities = (row.cities ?? []).filter((c) => n(c.views) >= MIN_PLACE_VIEWS).map((c) => ({ country: c.country, region: c.region, city: c.city, share: share(n(c.views)) }));
  out.topCountries = out.countries.slice(0, 5);
  out.topCities = out.cities.slice(0, 5).map(({ country, city, share: s }) => ({ country, city, share: s }));
  return out;
}

/**
 * Estimated views a month for a choice of locations: the measured monthly views × the slot's measured reach × the share of
 * views in those locations. Null when any part isn't known: an estimate is shown only when it rests on real numbers.
 */
export function estimateMonthlyReach(input: { audience: PublicAudience; slotReachPercent: number | null; targets: readonly { country: string; region?: string; city?: string }[] }): number | null {
  const { audience: a, slotReachPercent, targets } = input;
  if (a.monthlyViews === null || slotReachPercent === null) return null;
  const base = a.monthlyViews * (slotReachPercent / 100);
  if (targets.length === 0) return Math.round(base);
  if (!a.located) return null;
  // the country share covers its cities: a city inside an already-chosen country is not counted twice
  const wholeCountries = new Set(targets.filter((t) => !t.city && !t.region).map((t) => t.country));
  let share = 0;
  for (const c of wholeCountries) share += a.countries.find((x) => x.code === c)?.share ?? 0;
  for (const t of targets) {
    if (wholeCountries.has(t.country)) continue;
    if (t.city) share += a.cities.find((x) => x.country === t.country && x.city.toLowerCase() === t.city!.toLowerCase())?.share ?? 0;
    else if (t.region) share += a.cities.filter((x) => x.country === t.country && x.region === t.region).reduce((s, x) => s + x.share, 0);
  }
  return Math.round(base * (Math.min(100, share) / 100));
}

/** "12,400", then "12.4K" from ten thousand. */
export function compactCount(n: number): string {
  if (n < 10_000) return n.toLocaleString("en-US");
  if (n < 1_000_000) return `${(Math.floor(n / 100) / 10).toLocaleString("en-US")}K`;
  return `${(Math.floor(n / 100_000) / 10).toLocaleString("en-US")}M`;
}
