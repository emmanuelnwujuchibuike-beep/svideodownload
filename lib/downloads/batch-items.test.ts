import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { batchItemCapFor, DEFAULT_BATCH_ITEM_CAPS, readBatchItemCaps, validateBatchItemCaps } from "./batch-items";

/* Owner 2026-12-01: "the 20 at once in a single download — set the limit for Free and Pro and Business". */

describe("batch limits: items per download, per plan", () => {
  it("until the admin saves: Free 20, Pro and Business unlimited (today's behaviour)", () => {
    expect(batchItemCapFor("free")).toBe(20);
    expect(batchItemCapFor("pro")).toBeNull();
    expect(batchItemCapFor("business")).toBeNull();
  });
  it("each plan reads its own number", () => {
    const caps = { free: 10, pro: 40, business: null };
    expect(batchItemCapFor("free", caps)).toBe(10);
    expect(batchItemCapFor("pro", caps)).toBe(40);
    expect(batchItemCapFor("business", caps)).toBeNull();
  });
  it("validation: Free 1–50 (one ad covers a batch), Pro / Business empty or 1–1000, whole numbers only", () => {
    expect(validateBatchItemCaps({ free: 20, pro: null, business: 100 }).ok).toBe(true);
    for (const bad of [{ free: 0 }, { free: 51 }, { free: 2.5 }, { free: 20, pro: 0 }, { free: 20, business: 1001 }, { free: 20, pro: 3.5 }]) {
      expect(validateBatchItemCaps(bad).ok, JSON.stringify(bad)).toBe(false);
    }
  });
  it("a broken stored value reads as the defaults", () => {
    expect(readBatchItemCaps({ free: "lots" })).toEqual(DEFAULT_BATCH_ITEM_CAPS);
    expect(readBatchItemCaps(null)).toEqual(DEFAULT_BATCH_ITEM_CAPS);
  });
});

describe("🔴 enforced on the server, not only on the card", () => {
  it("the reward start refuses a batch over the plan's number, before any ad", () => {
    const r = readFileSync("app/api/rewards/download/start/route.ts", "utf8");
    expect(r).toContain("const cap = batchItemCapFor(await getUserPlan(userId), await getBatchItemCaps());");
    expect(r).toContain("if (cap !== null && parsed.data.items.length > cap)");
  });
  it("the download route lets one batch carry only the plan's number of files (plus retries)", () => {
    const q = readFileSync("lib/api/download-quota.ts", "utf8");
    expect(q).toContain("const batchRides = itemCap === null ? MAX_BATCH_RIDES : Math.min(MAX_BATCH_RIDES, itemCap * 2);");
  });
  it("the download card reads the plan's number — no hardcoded 20 left", () => {
    const card = readFileSync("features/downloader/preview-card.tsx", "utf8");
    expect(card).toContain("useBatchItemCap(batchItems.length > 1)");
    expect(card).not.toMatch(/FREE_BATCH_SELECT_LIMIT|FREE_SELECT_ALL_PROMPT_AT/);
  });
});
