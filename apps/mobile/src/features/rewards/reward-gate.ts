/**
 * The gate every free save in the app goes through (0365): ask the server what to play, show it full screen
 * (app/reward-ad.tsx), and hand back the granted reward session id for the save URL — or null when no ad is needed
 * (Pro / Business, or the admin turned the reward ad off). Cancelled = the member closed the ad before the reward.
 */
import { FrenzsaveError, type RewardStartView } from "@frenzsave/sdk";

import { getApi } from "@/lib/api";

export type RewardGateResult = { ok: true; reward: string | null } | { ok: false; cancelled: true } | { ok: false; message: string };

let pending: { view: Extract<RewardStartView, { required: true }>; resolve: (r: RewardGateResult) => void } | null = null;

/** The ad screen reads what to play from here. */
export function pendingReward() {
  return pending;
}

/** The ad screen's answer (exactly once; later calls are ignored). */
export function settleReward(r: RewardGateResult) {
  const p = pending;
  pending = null;
  p?.resolve(r);
}

export async function requestReward(items: number, router: { push(href: "/reward-ad"): void }): Promise<RewardGateResult> {
  let view: RewardStartView;
  try {
    view = await getApi().rewardStart(Math.max(1, Math.min(50, items)));
  } catch (e) {
    return { ok: false, message: e instanceof FrenzsaveError && e.message ? e.message : "Saving isn't available right now. Try again." };
  }
  if (!view.required) return { ok: true, reward: null };
  // an older gate still open (shouldn't happen): close it as cancelled
  settleReward({ ok: false, cancelled: true });
  return new Promise<RewardGateResult>((resolve) => {
    pending = { view, resolve };
    router.push("/reward-ad");
  });
}
