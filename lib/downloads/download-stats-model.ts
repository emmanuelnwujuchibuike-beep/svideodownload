/**
 * The download figures behind the count beside the paste box and its sheet (owner, 2026-12-04) — the shape, the parser
 * and the Sample ×10 scaling. Pure: the server route builds it, the browser reads it.
 *
 * Every figure counts FILES: a post with 6 media saved is 6 (lib/downloads/public-count.ts has the why).
 */

export const SAMPLE_MULTIPLIER = 10;

export interface DownloadStats {
  total: number;
  last24h: number;
  /** null before migration 0339 has run */
  last7d: number | null;
  last30d: number | null;
  /** all-time per platform, largest first, with each platform's last 24 hours */
  platforms: { platform: string; total: number; last24h: number | null }[];
  /** the last 24 hours, one bucket per hour, oldest first (empty before 0339) */
  hours: { at: string; n: number }[];
  /** the admin's test switch: every figure is ×10 and the page says "Sample" */
  sample: boolean;
}

const n = (v: unknown): number => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0;
};
const nn = (v: unknown): number | null => (v === null || v === undefined ? null : n(v));

/** Scale every figure ×10 while the sample switch is on (the label says so — download-box.tsx). */
export function withSample(s: DownloadStats, sample: boolean): DownloadStats {
  if (!sample) return { ...s, sample: false };
  const x = (v: number) => v * SAMPLE_MULTIPLIER;
  const xn = (v: number | null) => (v === null ? null : v * SAMPLE_MULTIPLIER);
  return {
    total: x(s.total),
    last24h: x(s.last24h),
    last7d: xn(s.last7d),
    last30d: xn(s.last30d),
    platforms: s.platforms.map((p) => ({ platform: p.platform, total: x(p.total), last24h: xn(p.last24h) })),
    hours: s.hours.map((h) => ({ at: h.at, n: x(h.n) })),
    sample: true,
  };
}

/** Malformed ⇒ null ⇒ nothing is shown (never a guessed number). */
export function parseDownloadStats(raw: unknown): DownloadStats | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.total !== "number" || typeof r.last24h !== "number") return null;
  return {
    total: n(r.total),
    last24h: n(r.last24h),
    last7d: nn(r.last7d),
    last30d: nn(r.last30d),
    platforms: Array.isArray(r.platforms)
      ? (r.platforms as Record<string, unknown>[]).filter((p) => p && typeof p.platform === "string").map((p) => ({ platform: String(p.platform), total: n(p.total), last24h: nn(p.last24h) }))
      : [],
    hours: Array.isArray(r.hours) ? (r.hours as Record<string, unknown>[]).filter((h) => h && typeof h.at === "string").map((h) => ({ at: String(h.at), n: n(h.n) })) : [],
    sample: r.sample === true,
  };
}

/** The public route's address — a 30-second bucket, so the CDN answers repeats and a refresh shows new downloads soon. */
export const DOWNLOAD_STATS_BUCKET_MS = 30_000;
export function downloadStatsUrl(now: number = Date.now()): string {
  return `/api/downloads/stats?b=${Math.floor(now / DOWNLOAD_STATS_BUCKET_MS)}`;
}
