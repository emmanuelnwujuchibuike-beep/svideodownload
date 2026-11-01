/**
 * Load / stress / soak — the numbers and the verdict (2026-10-31).
 *
 * The admin Quality page listed "Load / stress / soak" as PLANNED. scripts/load-test.mjs fires real
 * requests at a running site and hands every response time + status here; this file turns them into
 * percentiles and a pass/fail against thresholds. Pure, so the verdict itself is unit-tested
 * (load-stats.test.ts) — a load test that can't fail proves nothing.
 *
 * Every number is MEASURED from the run; nothing here is an estimate.
 */

export interface LoadSample {
  ms: number;
  status: number;
}

export interface LoadThresholds {
  /** p95 response time ceiling, ms */
  p95Ms: number;
  /** p99 response time ceiling, ms */
  p99Ms: number;
  /** highest share of failed requests (status 0 = network error, or ≥ 500), 0–1 */
  maxErrorRate: number;
}

export const DEFAULT_THRESHOLDS: LoadThresholds = { p95Ms: 2000, p99Ms: 4000, maxErrorRate: 0.01 };

export interface LoadReport {
  requests: number;
  errors: number;
  errorRate: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  /** requests per second over the run's wall time */
  rps: number;
  pass: boolean;
  failures: string[];
}

/** Nearest-rank percentile of an ascending list. */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1]!;
}

export const isError = (s: LoadSample) => s.status === 0 || s.status >= 500;

export function summarize(samples: readonly LoadSample[], wallMs: number, t: LoadThresholds = DEFAULT_THRESHOLDS): LoadReport {
  const times = samples.map((s) => s.ms).sort((a, b) => a - b);
  const errors = samples.filter(isError).length;
  const requests = samples.length;
  const errorRate = requests ? errors / requests : 1;
  const r = {
    requests,
    errors,
    errorRate,
    p50: percentile(times, 50),
    p95: percentile(times, 95),
    p99: percentile(times, 99),
    max: times[times.length - 1] ?? 0,
    rps: wallMs > 0 ? (requests * 1000) / wallMs : 0,
  };
  const failures: string[] = [];
  if (requests === 0) failures.push("no requests completed");
  if (r.p95 > t.p95Ms) failures.push(`p95 ${r.p95} ms > ${t.p95Ms} ms`);
  if (r.p99 > t.p99Ms) failures.push(`p99 ${r.p99} ms > ${t.p99Ms} ms`);
  if (errorRate > t.maxErrorRate) failures.push(`error rate ${(errorRate * 100).toFixed(2)}% > ${(t.maxErrorRate * 100).toFixed(2)}%`);
  return { ...r, pass: failures.length === 0, failures };
}
