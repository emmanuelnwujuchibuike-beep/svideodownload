import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { completeWithRetry, nextRewardStep, secondsLeft } from "./reward-flow";

const root = resolve(__dirname, "../../../../..");
const campaign = { id: "c1", creativeId: "cr1", videoUrl: "https://cdn.test/v.mp4", posterUrl: null, headline: "Hi", advertiser: "Brand", destinationUrl: "https://brand.test", duration: 20, seconds: 15 };
const view = (o: Record<string, unknown> = {}) => ({ required: true as const, sessionId: "s1", admobUnit: "ca-app-pub-1/2", campaign, ...o });

describe("0365: the reward ad before a free save — AdMob, then a Frenz campaign, then none", () => {
  it("AdMob first when the admin set a unit and the build carries AdMob", () => {
    expect(nextRewardStep(view(), true, new Set())).toEqual({ kind: "admob", unit: "ca-app-pub-1/2" });
  });
  it("🔴 the Frenz campaign when AdMob is off, missing from the build or had no ad", () => {
    expect(nextRewardStep(view({ admobUnit: null }), true, new Set()).kind).toBe("campaign");
    expect(nextRewardStep(view(), false, new Set()).kind).toBe("campaign");
    expect(nextRewardStep(view(), true, new Set(["admob"])).kind).toBe("campaign");
  });
  it("no ad only when neither has one", () => {
    expect(nextRewardStep(view({ campaign: null }), false, new Set())).toEqual({ kind: "none" });
    expect(nextRewardStep(view(), true, new Set(["admob", "campaign"]))).toEqual({ kind: "none" });
  });
  it("the countdown", () => {
    expect(secondsLeft(0, 15, 0)).toBe(15);
    expect(secondsLeft(0, 15, 14_200)).toBe(1);
    expect(secondsLeft(0, 15, 20_000)).toBe(0);
  });
  it("waits out the server's 'not yet', then gives up", async () => {
    let n = 0;
    const slept: number[] = [];
    const id = await completeWithRetry(async () => (++n < 3 ? Promise.reject({ retryAfter: 2 }) : { sessionId: "s1" }), (e) => e as { retryAfter: number }, async (ms) => void slept.push(ms));
    expect(id).toBe("s1");
    expect(slept).toEqual([2000, 2000]);
    expect(await completeWithRetry(async () => Promise.reject(new Error("no")), () => null, async () => undefined)).toBeNull();
    expect(await completeWithRetry(async () => Promise.reject({}), () => ({}), async () => undefined, 3)).toBeNull();
  });
  it("🔴 every free save path asks for the reward and passes it to the server", () => {
    const read = (p: string) => readFileSync(resolve(root, p), "utf8");
    for (const p of ["apps/mobile/src/app/scan-rewatch.tsx", "apps/mobile/src/app/multi-save.tsx", "apps/mobile/src/app/wallpapers.tsx", "apps/mobile/src/features/feed/download-post.ts"]) {
      expect(read(p), p).toMatch(/requestReward\(/);
    }
    expect(read("apps/mobile/src/features/scan-rewatch/save-items.ts")).toMatch(/mediaFileUrl\(\{[^}]*reward/);
  });
});
