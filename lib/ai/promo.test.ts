import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { KLING_VIDEO_MODELS } from "@/lib/ai/kling/features/capabilities";

import { AI_PROMO, aiPromoDue, isAiPromoPage, recentShows, withShow } from "./promo";

/*
  The Frenz AI popup (owner, 2026-12-05): "shows 5 seconds after landing ... It should show only 5 times a week",
  on "the landing/Download page", and it must not touch the landing's LCP/FCP (hard law).
*/
const DAY = 24 * 60 * 60 * 1000;
const src = (p: string) => readFileSync(p, "utf8");

describe("when the Frenz AI popup may show", () => {
  it("5 seconds in, on the landing and the Download page only", () => {
    expect(AI_PROMO.delayMs).toBe(5_000);
    expect(isAiPromoPage("/")).toBe(true);
    expect(isAiPromoPage("/downloads")).toBe(true);
    for (const p of ["/ai", "/downloads/history", "/feed", "/tiktok-downloader", "/me"]) expect(isAiPromoPage(p), p).toBe(false);
  });

  it("at most 5 times in any 7 days — a rolling week", () => {
    const now = 100 * DAY;
    let raw: string | null = null;
    for (let i = 0; i < 5; i++) {
      expect(aiPromoDue(raw, now + i * 1000), `show ${i + 1}`).toBe(true);
      raw = withShow(raw, now + i * 1000);
    }
    // teeth: the 6th inside the week is refused
    expect(aiPromoDue(raw, now + 6 * DAY)).toBe(false);
    // a week after the first show, one slot frees
    expect(aiPromoDue(raw, now + 7 * DAY + 1)).toBe(true);
  });

  it("a hand-edited or broken value never unlocks extra shows, and never crashes", () => {
    const now = 100 * DAY;
    expect(recentShows("not json", now)).toEqual([]);
    expect(recentShows('{"a":1}', now)).toEqual([]);
    // future stamps and junk are dropped; the list never grows past 5
    expect(recentShows(JSON.stringify([now + DAY, "x", now - 1, now - 2]), now)).toEqual([now - 1, now - 2]);
    expect(JSON.parse(withShow(JSON.stringify(Array.from({ length: 9 }, (_, i) => now - i)), now))).toHaveLength(AI_PROMO.perWeek);
  });
});

describe("the popup costs the landing nothing until it shows", () => {
  const trigger = src("features/ai/promo/frenz-ai-promo-trigger.tsx");

  it("the trigger is mounted with the deferred islands, and the popup is a dynamic import", () => {
    expect(src("features/app-shell/deferred-shell.tsx")).toContain("<FrenzAiPromoTrigger />");
    expect(trigger).toMatch(/dynamic\(\(\) => import\("@\/features\/ai\/promo\/frenz-ai-promo"\)/);
    // teeth: a static import of the popup would put it in every page's first load
    expect(trigger).not.toMatch(/^import .*frenz-ai-promo";$/m);
    // no animation library on the landing (rule-landing-1600ms-budget)
    expect(src("features/ai/promo/frenz-ai-promo.tsx")).not.toContain("framer-motion");
  });

  it("says the newest model the tools really run — Kling 4.0 today", () => {
    expect(KLING_VIDEO_MODELS[0]!.label).toBe("Kling 4.0");
    expect(src("features/ai/promo/frenz-ai-promo.tsx")).toContain("{NEWEST.label} available");
  });
});
