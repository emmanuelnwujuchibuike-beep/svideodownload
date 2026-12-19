import "server-only";

import { phoneCounterKeys } from "@/lib/api/download-quota";
import { freeLimitsFor } from "@/lib/downloads/audience-limits-server";
import { limitRegion } from "@/lib/geo/limit-region";
import { getUserPlan } from "@/lib/monetization/plan";
import type { LimitPeriod } from "@/lib/monetization/upgrade-event";
import { peekDaily, peekWeekly } from "@/lib/rate-limit";

/*
  ── A FREE ACCOUNT AT ITS LIMIT CANNOT EVEN FETCH (owner 2026-12-19) ───────────────────────────────────────────────────
  "Make free users not even get a fetch link when they reach limit — a strong hard security that users never reset their
  limit on clearing browser or anything. Immediately they paste the link and click fetch, it should tell them to upgrade
  to Pro and the price, never show an ad or try to download."

  Read-only: counts nothing, spends nothing. The SAME counters the download route charges (lib/api/download-quota.ts):
  the ACCOUNT's day and week, and the PHONE's — its device id and its hardware fingerprint, which survive clearing the
  browser and a second account on the same phone. Nothing on the device decides it. Pro and Business answer null at once.
  Fails open (null) only when the counter store can't be read, like every other limit here.
*/
export interface LimitAsk {
  request: Request;
  userId: string;
  device?: string | null;
  fingerprint?: string | null;
}

/** Is the rule's count used up? 0 = no daily cap (consumeDaily's own rule); weekly null = none. */
export function overLimit(day: number, week: number, rule: { downloads: number; weeklyDownloads: number | null }): LimitPeriod | null {
  if (rule.weeklyDownloads !== null && week >= rule.weeklyDownloads) return "week";
  if (rule.downloads > 0 && day >= rule.downloads) return "day";
  return null;
}

export async function freeLimitHit({ request, userId, device = null, fingerprint = null }: LimitAsk): Promise<LimitPeriod | null> {
  try {
    if ((await getUserPlan(userId)) !== "free") return null;
    const rule = await freeLimitsFor({ signedIn: true, country: limitRegion(request.headers).country, userId, device: { id: device, fingerprint } });
    const keys = [`dl:u:${userId}`, ...phoneCounterKeys(device, fingerprint)];
    const counts = await Promise.all(keys.map(async (k) => [await peekDaily(k), rule.weeklyDownloads === null ? 0 : await peekWeekly(k)] as const));
    for (const [day, week] of counts) {
      const hit = overLimit(day, week, rule);
      if (hit) return hit;
    }
    return null;
  } catch {
    return null;
  }
}

/** The preview route's refusal — the browser opens the Upgrade to Pro sheet with the price, and nothing else. */
export const LIMIT_FETCH_MESSAGE = "You've reached your free download limit. Upgrade to Pro to keep downloading.";
