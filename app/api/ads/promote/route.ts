import { advertiserRoute, str } from "@/lib/ads-platform/advertiser-route";
import { createPromotion, promoteMenu } from "@/lib/ads-platform/promote-server";
import { parseTargetViews } from "@/lib/ads-platform/views-pricing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * GET /api/ads/promote?post=<id> — what the Promote screen shows for one of the member's posts: can it be promoted
 * (and if not, why), the placements it would show in, how much of a long video plays, and the admin's Everywhere menu.
 */
export function GET(request: Request) {
  const postId = new URL(request.url).searchParams.get("post") ?? "";
  return advertiserRoute(request, ({ db, userId }) => promoteMenu(db, userId, postId.slice(0, 64)));
}

/**
 * POST /api/ads/promote — make the Everywhere application from a post (migration 0363): a campaign in every placement
 * that fits it, each showing the post itself. Nothing is uploaded. The answer's campaignId goes to
 * /api/ads/promote/submit, then to the same payment as any application.
 */
export function POST(request: Request) {
  return advertiserRoute(request, ({ db, userId, body }) => {
    const views = body.pricingModel === "views_based";
    return createPromotion(db, userId, {
      postId: str(body.postId, 64),
      pricingModel: views ? "views_based" : "fixed_period",
      durationId: str(body.durationId, 64),
      targetViews: views ? parseTargetViews(body.targetViews) : null,
      targetLocations: body.targetLocations,
    });
  });
}
