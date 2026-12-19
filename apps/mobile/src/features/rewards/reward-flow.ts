/**
 * The reward ad before a free save in the app (0365, owner 2026-12-19: "Remember the reward ad and all ad for free
 * users on the app" — "AdMob, then Frenz campaigns"). The PURE decisions; reward-gate.ts and app/reward-ad.tsx do the I/O.
 *
 * Order: Google AdMob (when the admin set this platform's unit AND the app build carries AdMob), then the Frenz
 * ad-platform video campaign the server picked, then no ad — the server only grants "none" when it offered no campaign.
 */
import type { RewardAdSource, RewardStartView } from "@frenzsave/sdk";

export type RewardStep =
  | { kind: "admob"; unit: string }
  | { kind: "campaign"; campaign: NonNullable<Extract<RewardStartView, { required: true }>["campaign"]> }
  | { kind: "none" };

/** What to try next, given what already failed (AdMob had no ad, or the campaign video wouldn't play). */
export function nextRewardStep(view: Extract<RewardStartView, { required: true }>, admobInApp: boolean, failed: ReadonlySet<RewardAdSource>): RewardStep {
  if (view.admobUnit && admobInApp && !failed.has("admob")) return { kind: "admob", unit: view.admobUnit };
  if (view.campaign && !failed.has("campaign")) return { kind: "campaign", campaign: view.campaign };
  return { kind: "none" };
}

/** Seconds left on the campaign's countdown ("Reward in 7s"), never below 0. */
export function secondsLeft(startedAt: number, need: number, now: number): number {
  return Math.max(0, Math.ceil(need - (now - startedAt) / 1000));
}

export type RetryInfo = { retryAfter?: number } | null;

/**
 * Ask the server to grant the session, waiting out its "not yet" (409 with retryAfter: the ad's minimum time, or
 * AdMob's server-side verification still on its way) a few times. Returns the granted session id, or null.
 */
export async function completeWithRetry(
  complete: () => Promise<{ sessionId: string }>,
  retryOf: (e: unknown) => RetryInfo,
  sleep: (ms: number) => Promise<void>,
  maxTries = 6,
): Promise<string | null> {
  for (let i = 0; i < maxTries; i++) {
    try {
      return (await complete()).sessionId;
    } catch (e) {
      const r = retryOf(e);
      if (!r || i === maxTries - 1) return null;
      await sleep(Math.min(10, Math.max(1, r.retryAfter ?? 2)) * 1000);
    }
  }
  return null;
}
