import { describe, expect, it } from "vitest";

import { allocate, reportByDay, reportBySlot } from "./campaign-report";

const rows = [
  { day: "2026-11-01", placement_code: "feed_banner", impressions: 300, clicks: 30 },
  { day: "2026-11-01", placement_code: "history_grid", impressions: 100, clicks: 1 },
  { day: "2026-11-02", placement_code: "feed_banner", impressions: 100, clicks: 9 },
];

describe("campaign results by slot and by day", () => {
  it("adds up each slot, biggest first, with its CTR", () => {
    const r = reportBySlot(rows, 1000);
    expect(r.map((x) => x.key)).toEqual(["feed_banner", "history_grid"]);
    expect(r[0]).toMatchObject({ impressions: 400, clicks: 39, ctr: 9.75 });
    expect(r[1]).toMatchObject({ impressions: 100, clicks: 1, ctr: 1 });
  });

  it("shares what was paid by impressions", () => {
    const r = reportBySlot(rows, 1000);
    expect(r.map((x) => x.spendCents)).toEqual([800, 200]);
  });

  it("days come newest first", () => {
    const r = reportByDay(rows, 1000);
    expect(r.map((x) => x.key)).toEqual(["2026-11-02", "2026-11-01"]);
    expect(r.map((x) => x.spendCents)).toEqual([200, 800]);
  });

  it("no impressions means no CTR, not 0%", () => {
    const [r] = reportByDay([{ day: "2026-11-01", impressions: 0, clicks: 0 }], 500);
    expect(r?.ctr).toBeNull();
    expect(r?.spendCents).toBe(0);
  });

  it("a free campaign shows no spend", () => {
    expect(reportBySlot(rows, 0).map((x) => x.spendCents)).toEqual([0, 0]);
  });
});

describe("sharing out money", () => {
  it("never loses or invents a cent", () => {
    for (const [total, w] of [[100, [1, 1, 1]], [1001, [7, 3, 2, 9]], [1, [5, 5]], [999, [1]]] as const) {
      expect(allocate(total, w).reduce((a, b) => a + b, 0), `${total}`).toBe(total);
    }
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
  });

  it("nothing to share by shares nothing", () => {
    expect(allocate(100, [0, 0])).toEqual([0, 0]);
    expect(allocate(0, [1, 2])).toEqual([0, 0]);
  });
});
