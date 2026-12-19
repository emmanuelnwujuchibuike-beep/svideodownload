import { advertiserRoute, str } from "@/lib/ads-platform/advertiser-route";
import { submitPromotion } from "@/lib/ads-platform/promote-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/ads/promote/submit — lock a promoted post's price (the existing submit: the database's own quote, per
 * campaign, split from the one Everywhere price). The link is the post itself; the member accepts the Advertising
 * Rules on the Promote screen. The answer is the locked amount the payment charges.
 */
export function POST(request: Request) {
  return advertiserRoute(request, ({ db, userId, body }) =>
    submitPromotion(db, userId, {
      campaignId: str(body.campaignId, 64),
      rulesAccepted: body.rulesAccepted === true,
      rulesVersion: str(body.rulesVersion, 32),
      deviceId: str(body.deviceId, 64) || null,
    }),
  );
}
