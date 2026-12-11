import type { EligibleAd } from "./eligibility";
import type { Pool } from "./serving-state";

/*
  🔴 ONE DOWNLOAD REWARD VIDEO FOR ALL THREE DOWNLOAD MOMENTS (owner, 2026-12-10: "make video reward ad in self ad to be both HD,
  batch Download and Download complete together and not separated"). An advertiser buys ONE product — the Download reward video
  (the hd_download_reward placement, renamed by migration 0343) — and it plays at Download complete, at the HD download unlock
  and at the Batch download unlock. The other two placements are no longer offered for sale (offer.ts BUNDLED_PLACEMENTS); an
  ad already bought on any of the three runs at all three:
    · the moments share one pool (features/ads-platform/serve/self-moments.tsx) — the moment's own ads first
    · an unlock gate needs an ad that ENDS: only videos and slideshows join a gate, never an image
    · each ad still reports the view type its own campaign format accepts (track_ad_events checks it): `eventsAsReward`
*/
export const DOWNLOAD_REWARD_BUNDLE: readonly string[] = ["download_completed_interstitial", "hd_download_reward", "batch_download_reward"];
/** The one placement sold for the bundle. */
export const DOWNLOAD_REWARD_PLACEMENT = "hd_download_reward";
/** The reward-video placements: their campaigns report reward_video_* events, the others interstitial_view. */
export const REWARD_EVENT_PLACEMENTS: ReadonlySet<string> = new Set(["ai_video_save_reward", "hd_download_reward", "batch_download_reward"]);

const GATES: ReadonlySet<string> = new Set(["hd_download_reward", "batch_download_reward"]);
const moving = (a: EligibleAd) => a.mediaType === "video" || a.mediaType === "slides";

export const inDownloadRewardBundle = (placement: string): boolean => DOWNLOAD_REWARD_BUNDLE.includes(placement);

/**
 * The pool a bundled moment draws from: its own ads, then the other two placements' (deduped), with images left out of a gate.
 * `source` says which placement each ad came from, so its events fit its own campaign. A placement outside the bundle: unchanged.
 */
export function bundledPool(placement: string, poolOf: (placement: string) => Pool): { pool: Pool; source: Map<string, string> } {
  const own = poolOf(placement);
  const source = new Map<string, string>();
  for (const a of own.ads) source.set(a.cr, placement);
  if (!inDownloadRewardBundle(placement)) return { pool: own, source };
  const gate = GATES.has(placement);
  const ads: EligibleAd[] = [];
  let rules = own.rules;
  for (const p of [placement, ...DOWNLOAD_REWARD_BUNDLE.filter((x) => x !== placement)]) {
    const pool = p === placement ? own : poolOf(p);
    rules = rules ?? pool.rules;
    for (const a of pool.ads) {
      if (gate && !moving(a)) continue;
      if (ads.some((x) => x.cr === a.cr)) continue;
      ads.push(a);
      if (!source.has(a.cr)) source.set(a.cr, p);
    }
  }
  return { pool: { ads, rules }, source };
}
