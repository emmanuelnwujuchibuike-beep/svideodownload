/**
 * The reward ad before a free app save (0365, owner 2026-12-19: "AdMob, then Frenz campaigns") — the PURE rules.
 *
 *   start    → the server opens a reward session for one Save tap (N files) and says what to play: the platform's AdMob
 *              unit (if the admin set one), else/also a Frenz ad-platform VIDEO campaign (if the fallback is on and one
 *              is live), else nothing.
 *   complete → the app reports what played. Granted when:
 *                admob     — AdMob's server-side verification already granted it (requireAdmobSsv on), or the ad ran
 *                            at least ADMOB_MIN_SECONDS since start (requireAdmobSsv off);
 *                campaign  — the campaign offered at start, played for campaignMinSeconds since start;
 *                none      — only when no campaign was offered (AdMob had no fill and there was no Frenz video).
 *   The save route then spends one file of the granted session per file saved (claim_app_save_monthly).
 */
import type { EligibleAd } from "@/lib/ads-platform/eligibility";

export const ADMOB_MIN_SECONDS = 5;
export const REWARD_MAX_ITEMS = 50;
export type RewardSource = "admob" | "campaign" | "none";

export interface RewardCampaign {
  id: string;
  creativeId: string;
  videoUrl: string;
  posterUrl: string | null;
  headline: string | null;
  advertiser: string;
  destinationUrl: string;
  /** the video's own length, when known */
  duration: number | null;
}

type Payload = { enabled?: boolean; placements?: Record<string, { ads?: EligibleAd[] }> } | null | undefined;
const https = (u: unknown): u is string => typeof u === "string" && /^https:\/\/[^\s]+$/.test(u);

/** Every live VIDEO campaign in the serving payload that may play anywhere (no place targeting; the app doesn't know it). */
export function rewardCampaigns(payload: Payload, now: number): RewardCampaign[] {
  if (!payload?.enabled || !payload.placements) return [];
  const seen = new Set<string>();
  const out: RewardCampaign[] = [];
  for (const p of Object.values(payload.placements)) {
    for (const ad of p.ads ?? []) {
      if (ad.mediaType !== "video" || ad.locs?.length || seen.has(ad.cr)) continue;
      if (!https(ad.media) || !https(ad.url) || !(Date.parse(ad.start) <= now && now < Date.parse(ad.end))) continue;
      seen.add(ad.cr);
      out.push({
        id: ad.c,
        creativeId: ad.cr,
        videoUrl: ad.media,
        posterUrl: https(ad.thumb) ? ad.thumb : null,
        headline: ad.headline,
        advertiser: ad.sponsor,
        destinationUrl: ad.url,
        duration: ad.duration,
      });
    }
  }
  return out;
}

export function pickRewardCampaign(payload: Payload, now: number, rand: () => number = Math.random): RewardCampaign | null {
  const all = rewardCampaigns(payload, now);
  return all.length ? all[Math.floor(rand() * all.length) % all.length]! : null;
}

/** The seconds a Frenz campaign must play: the admin's minimum, never longer than the video itself. */
export function campaignSeconds(minSeconds: number, duration: number | null): number {
  return duration && duration > 0 ? Math.max(1, Math.min(minSeconds, Math.floor(duration))) : minSeconds;
}

export interface RewardSessionRow {
  status: "started" | "granted";
  source: string | null;
  campaign_id: string | null;
  created_at: string;
  expires_at: string;
}

export type GrantVerdict =
  | { grant: true; source: "admob" | "admob_ssv" | "campaign" | "none" }
  | { grant: false; reason: "expired" | "too_soon" | "pending_ssv" | "wrong_campaign" | "ad_available" | "bad_source"; retryAfter?: number };

/** May this reward session be granted for what the app says played? `minCampaign` = the seconds the campaign had to play. */
export function decideGrant(
  row: RewardSessionRow,
  claim: { source: string; campaignId?: string | null },
  opts: { requireAdmobSsv: boolean; minCampaign: number; now: number },
): GrantVerdict {
  if (row.status === "granted") return { grant: true, source: (row.source as "admob") ?? "none" };
  if (Date.parse(row.expires_at) <= opts.now) return { grant: false, reason: "expired" };
  const elapsed = (opts.now - Date.parse(row.created_at)) / 1000;
  // one second of slack for the clocks and the round trip
  const wait = (need: number) => (elapsed + 1 >= need ? null : Math.ceil(need - elapsed));
  if (claim.source === "admob") {
    if (opts.requireAdmobSsv) return { grant: false, reason: "pending_ssv", retryAfter: 2 };
    const w = wait(ADMOB_MIN_SECONDS);
    return w === null ? { grant: true, source: "admob" } : { grant: false, reason: "too_soon", retryAfter: w };
  }
  if (claim.source === "campaign") {
    if (!row.campaign_id || claim.campaignId !== row.campaign_id) return { grant: false, reason: "wrong_campaign" };
    const w = wait(opts.minCampaign);
    return w === null ? { grant: true, source: "campaign" } : { grant: false, reason: "too_soon", retryAfter: w };
  }
  if (claim.source === "none") return row.campaign_id ? { grant: false, reason: "ad_available" } : { grant: true, source: "none" };
  return { grant: false, reason: "bad_source" };
}
