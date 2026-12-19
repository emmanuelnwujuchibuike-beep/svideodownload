import type { LipSyncQuoteAnswer } from "@frenzsave/sdk";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { canStartLipSync, lipSyncPriceLine, lipSyncSpan } from "./lip-sync-rules";

const answer = (complimentary: boolean, credits: number | null = 40): LipSyncQuoteAnswer => ({
  quote: { id: "q".repeat(20), durationMs: 5000, speechSource: "text", speechPath: "tts", textCharacters: 10, routeKey: "route-key", totalCents: 100, currency: "USD", pricingConfigVersion: 1, expiresAt: "2026-12-20T00:00:00Z", credits },
  billing: { complimentary, remaining: complimentary ? 1 : 0, reason: null },
});

describe("lip sync in the app", () => {
  it("uses the whole video, or the first allowed seconds of a longer one", () => {
    expect(lipSyncSpan(8_000, 60, 2)).toEqual({ selectedMs: 8000, trim: null, problem: null });
    expect(lipSyncSpan(90_000, 60, 2)).toEqual({ selectedMs: 60000, trim: { startMs: 0, endMs: 60000 }, problem: null });
    expect(lipSyncSpan(1_000, 60, 2).problem).toMatch(/at least 2 seconds/);
  });
  it("on iPhone only a free lip sync starts, and no price is ever shown", () => {
    expect(canStartLipSync("ios", answer(true))).toBe(true);
    expect(canStartLipSync("ios", answer(false))).toBe(false);
    expect(lipSyncPriceLine(answer(false), "ios")).not.toMatch(/credit|\$/i);
    expect(canStartLipSync("android", answer(false))).toBe(true);
    expect(lipSyncPriceLine(answer(false), "android")).toBe("40 credits");
    expect(canStartLipSync("ios", null)).toBe(false);
  });
  it("the screen asks before it sends anything, and uploads to the server's signed target", () => {
    const screen = readFileSync(resolve(__dirname, "../../app/ai-lip-sync.tsx"), "utf8");
    expect(screen).toMatch(/await ensureAiConsent\(router\)/);
    expect(screen).toMatch(/httpMethod: "PUT"/);
  });
});
