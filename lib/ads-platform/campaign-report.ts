/**
 * The advertiser's results by slot and by day (owner, 2026-11-06). Pure, from the same daily rows the dashboard already
 * reads. A campaign is bought as a package, not per impression, so "spend" per slot or day is the amount really paid shared
 * out by impressions, and the shares always add up to exactly what was paid.
 */
export interface ReportRow {
  key: string;
  impressions: number;
  clicks: number;
  /** clicks ÷ impressions, 0–100. Null with no impressions: never a made-up 0%. */
  ctr: number | null;
  spendCents: number;
}

type Stat = { day: string; placement_code?: string | null; impressions: number; clicks: number };

/** Split `total` by weight with no cent lost or invented (largest remainder). With no weight at all, nothing is allocated. */
export function allocate(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (sum <= 0 || total <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (Math.max(0, w) / sum) * total);
  const out = exact.map(Math.floor);
  let left = Math.round(total - out.reduce((a, b) => a + b, 0));
  const order = exact.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i]! += 1;
    left -= 1;
  }
  return out;
}

function group(rows: readonly Stat[], keyOf: (r: Stat) => string, paidCents: number): ReportRow[] {
  const m = new Map<string, { impressions: number; clicks: number }>();
  for (const r of rows) {
    const k = keyOf(r);
    const t = m.get(k) ?? { impressions: 0, clicks: 0 };
    t.impressions += r.impressions;
    t.clicks += r.clicks;
    m.set(k, t);
  }
  const keys = [...m.keys()];
  const spend = allocate(paidCents, keys.map((k) => m.get(k)!.impressions));
  return keys.map((key, i) => {
    const t = m.get(key)!;
    return { key, impressions: t.impressions, clicks: t.clicks, ctr: t.impressions > 0 ? (t.clicks / t.impressions) * 100 : null, spendCents: spend[i]! };
  });
}

/** Largest first. */
export function reportBySlot(rows: readonly Stat[], paidCents: number): ReportRow[] {
  return group(rows, (r) => r.placement_code ?? "other", paidCents).sort((a, b) => b.impressions - a.impressions || a.key.localeCompare(b.key));
}

/** Newest first. */
export function reportByDay(rows: readonly Stat[], paidCents: number): ReportRow[] {
  return group(rows, (r) => r.day, paidCents).sort((a, b) => b.key.localeCompare(a.key));
}
