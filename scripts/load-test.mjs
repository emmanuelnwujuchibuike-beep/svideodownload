/**
 * Load / stress / soak test (2026-10-31) — the admin Quality page's "Load / stress / soak" test type.
 *
 *   npm run test:load -- --url=https://frenzsave.com --concurrency=20 --duration=60
 *   npm run test:load -- --url=http://localhost:3000 --mode=stress     (ramps 5 → 80 users)
 *   npm run test:load -- --url=https://frenzsave.com --mode=soak --duration=1800
 *
 * Real requests from this machine to the public, cacheable entry routes (never a write, never a
 * signed-in page), every response timed, then percentiles + a pass/fail verdict from
 * lib/perf/load-stats.ts (unit-tested). Exit code 1 when a threshold fails, so CI can gate on it.
 *
 *   --paths=/,/login,/api/health   which routes (comma-separated; default: the cold-entry set)
 *   --p95=2000 --p99=4000 --errors=0.01   thresholds
 *
 * 🔴 Point it at production only on purpose: it is real traffic (Cloudflare and Vercel count it).
 */
import { performance } from "node:perf_hooks";

const arg = (k, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : d;
};
const url = arg("url", "http://localhost:3000").replace(/\/$/, "");
const mode = arg("mode", "load");
const duration = Number(arg("duration", mode === "soak" ? "1800" : "30")) * 1000;
const concurrency = Number(arg("concurrency", "10"));
const paths = arg("paths", "/,/login,/tiktok-video-downloader,/api/health").split(",").filter(Boolean);
const thresholds = { p95Ms: Number(arg("p95", "2000")), p99Ms: Number(arg("p99", "4000")), maxErrorRate: Number(arg("errors", "0.01")) };

// the verdict is the unit-tested lib/perf/load-stats.ts (Node ≥ 22.6 loads .ts natively); an older Node uses the
// same rules inline below — keep the two in step.
let summarize;
try {
  ({ summarize } = await import("../lib/perf/load-stats.ts"));
} catch {
  const percentile = (s, p) => (s.length ? s[Math.min(s.length, Math.max(1, Math.ceil((p / 100) * s.length))) - 1] : 0);
  summarize = (samples, wallMs, t) => {
    const times = samples.map((s) => s.ms).sort((a, b) => a - b);
    const errors = samples.filter((s) => s.status === 0 || s.status >= 500).length;
    const errorRate = samples.length ? errors / samples.length : 1;
    const r = { requests: samples.length, errors, errorRate, p50: percentile(times, 50), p95: percentile(times, 95), p99: percentile(times, 99), max: times.at(-1) ?? 0, rps: (samples.length * 1000) / wallMs };
    const failures = [];
    if (!samples.length) failures.push("no requests completed");
    if (r.p95 > t.p95Ms) failures.push(`p95 ${r.p95} ms > ${t.p95Ms} ms`);
    if (r.p99 > t.p99Ms) failures.push(`p99 ${r.p99} ms > ${t.p99Ms} ms`);
    if (errorRate > t.maxErrorRate) failures.push(`error rate ${(errorRate * 100).toFixed(2)}%`);
    return { ...r, pass: !failures.length, failures };
  };
}

const samples = [];
let stop = false;
let i = 0;
async function user() {
  while (!stop) {
    const path = paths[i++ % paths.length];
    const t0 = performance.now();
    let status = 0;
    try {
      const res = await fetch(url + path, { headers: { "user-agent": "frenz-load-test/1.0" }, redirect: "manual", signal: AbortSignal.timeout(15_000) });
      status = res.status;
      await res.arrayBuffer();
    } catch {
      status = 0;
    }
    samples.push({ ms: Math.round(performance.now() - t0), status, path });
  }
}

console.log(`${mode} test → ${url}  paths ${paths.join(" ")}  ${duration / 1000}s`);
const start = performance.now();
const users = [];
if (mode === "stress") {
  // ramp: add users in steps until 80 or the time runs out — where the tail starts to climb is the knee
  const steps = [5, 10, 20, 40, 80];
  const stepMs = duration / steps.length;
  for (const target of steps) {
    while (users.length < target) users.push(user());
    console.log(`  ${target} concurrent users`);
    await new Promise((r) => setTimeout(r, stepMs));
  }
} else {
  for (let u = 0; u < concurrency; u++) users.push(user());
  await new Promise((r) => setTimeout(r, duration));
}
stop = true;
await Promise.all(users);
const wall = performance.now() - start;

const report = summarize(samples, wall, thresholds);
console.log(`\nrequests ${report.requests}  rps ${report.rps.toFixed(1)}  errors ${report.errors} (${(report.errorRate * 100).toFixed(2)}%)`);
console.log(`p50 ${report.p50} ms  p95 ${report.p95} ms  p99 ${report.p99} ms  max ${report.max} ms`);
for (const p of paths) {
  const mine = samples.filter((s) => s.path === p).map((s) => s.ms).sort((a, b) => a - b);
  if (mine.length) console.log(`  ${p.padEnd(32)} n=${String(mine.length).padStart(5)}  p95 ${mine[Math.ceil(0.95 * mine.length) - 1]} ms`);
}
console.log(report.pass ? "\nPASS" : `\nFAIL: ${report.failures.join("; ")}`);
process.exit(report.pass ? 0 : 1);
