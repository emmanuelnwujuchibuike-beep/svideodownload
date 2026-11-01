import { describe, expect, it } from "vitest";

import { percentile, summarize } from "./load-stats";

describe("load test verdict (scripts/load-test.mjs)", () => {
  it("nearest-rank percentiles", () => {
    const xs = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(xs, 50)).toBe(50);
    expect(percentile(xs, 95)).toBe(95);
    expect(percentile(xs, 99)).toBe(99);
    expect(percentile([], 95)).toBe(0);
  });

  it("passes a healthy run", () => {
    const samples = Array.from({ length: 200 }, (_, i) => ({ ms: 100 + (i % 50), status: 200 }));
    const r = summarize(samples, 10_000);
    expect(r.pass).toBe(true);
    expect(r.rps).toBe(20);
  });

  it("FAILS a slow tail, a burst of 5xx, network errors, and an empty run", () => {
    const slow = Array.from({ length: 100 }, (_, i) => ({ ms: i < 90 ? 100 : 5000, status: 200 }));
    expect(summarize(slow, 1000).failures.join()).toMatch(/p95/);
    const broken = Array.from({ length: 100 }, (_, i) => ({ ms: 100, status: i < 5 ? 503 : 200 }));
    expect(summarize(broken, 1000).failures.join()).toMatch(/error rate/);
    const offline = [{ ms: 10, status: 0 }];
    expect(summarize(offline, 1000).pass).toBe(false);
    expect(summarize([], 1000).failures).toContain("no requests completed");
  });

  it("a 4xx is the site answering, not failing", () => {
    expect(summarize(Array.from({ length: 50 }, () => ({ ms: 50, status: 404 })), 1000).pass).toBe(true);
  });
});
