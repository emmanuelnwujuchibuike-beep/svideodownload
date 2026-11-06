import { getLandingSettings, type LandingSettings } from "@/lib/landing/settings";
import { cashOutLine, earnOpportunities } from "@/lib/profile-landing/earn";

import { earnGuides, type EarnFacts } from "./earn-guides";

/** What the earning guides may say, read from the live settings. Pure, so a test can switch each feature off. */
export function earnFactsFrom(s: Pick<LandingSettings, "frenzRewards" | "frenzCoin" | "frenzGift">): EarnFacts {
  const r = s.frenzRewards;
  const gifting = s.frenzGift.gifting;
  return {
    sub: r.sub,
    affiliate: r.exclusiveAffiliate,
    walletOn: s.frenzCoin.enabled,
    giftSharePercent: gifting ? gifting.recipientShareBp / 100 : null,
    giftHoldHours: gifting?.holdHours ?? 0,
    giftConvertible: !!s.frenzGift.conversion,
    activities: earnOpportunities(r).map(({ title, body }) => ({ title, body })),
    followerMilestones: r.enabled && r.followers.enabled ? r.followers.milestones : [],
    cashOut: cashOutLine(r),
  };
}

export async function liveEarnGuides() {
  return earnGuides(earnFactsFrom(await getLandingSettings()));
}
