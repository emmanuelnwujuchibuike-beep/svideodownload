import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
  Owner, 2026-11-27 (screenshot of the Creator Lounge): "this ad affiliate link and card shouldn't be in the creator
  lounge page, it should be in the ad page. What should be in the creator lounge is the exclusive affiliate and it
  should open the exclusive setup also in the creator lounge page."
*/
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("Creator Lounge carries the Exclusive affiliate programme; the ads link lives on the ads page", () => {
  const lounge = src("app/(app)/account/creator-lounge/page.tsx");
  it("the lounge opens the affiliate setup in place, with the same data as /exclusive/affiliate", () => {
    expect(lounge).toContain("<LoungeAffiliateSection {...affiliate} />");
    expect(lounge).toContain("loadAffiliateDashboardProps(user.id)");
    expect(src("app/(app)/exclusive/affiliate/page.tsx")).toContain("const props = await loadAffiliateDashboardProps(user.id);");
    expect(src("features/exclusive-affiliate/lounge-affiliate-section.tsx")).toContain("<AffiliateDashboard {...props} />");
  });
  it("teeth: the advertisers' referral card is gone from the lounge", () => {
    expect(lounge).not.toContain("ReferralCard");
    expect(lounge).not.toContain("loadReferralSummary");
  });
  it("…and is on the ads page, and every pointer to it says so", () => {
    expect(src("app/(marketing)/advertise/campaigns/page.tsx")).toContain("<ReferralCardLoader />");
    expect(src("app/api/ads/referral/route.ts")).toContain("loadReferralSummary(db, userId)");
    // the band moved to ad.frenzsave.com's home (2026-12-04): its link goes to Your ads on frenzsave.com
    const band = src("app/ads-site/page.tsx");
    expect(band).toContain("Get your link");
    expect(src("lib/ads-site/site.ts")).toContain("campaigns: `${MAIN_SITE_URL}/advertise/campaigns`");
    expect(band).not.toContain("Share your link from the Creator Lounge");
  });
});
