import { advertiserRoute, str } from "@/lib/ads-platform/advertiser-route";
import { AdApplicationError } from "@/lib/ads-platform/advertiser-server";
import { createAdCampaignPayment } from "@/lib/ads-platform/payment-server";
import { platformOf, refuseForPlatform } from "@/lib/payments/eligibility";
import { africaCheckout, parsePaymentRegion } from "@/lib/payments/region";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/ads/payment/create { campaignId, quoteId }
 *
 * Opens (or hands back) the hosted checkout for an application. The amount
 * is the quote's, the rail is Korapay (2026-12-11) for an advertiser whose
 * pick of Africa the server's own location check confirms - the body names
 * only WHICH campaign, WHICH quote and the region pick. Outside Africa the
 * wallet pays (crypto).
 * Answers { url } to redirect to, or { verifying: reference } when a
 * provider's answer was uncertain (never a second checkout - see
 * lib/ads-platform/payment-server.ts).
 */
export async function POST(request: Request) {
  // 0362: an Ad Campaign is an in-app placement — on iPhone it is paid in Frenz Coin only (lib/sdk/payments.ts)
  const pick = ((await request.clone().json().catch(() => null)) as { region?: unknown } | null)?.region;
  const notHere = await refuseForPlatform(request, "ad_campaign", pick === "world" ? "frenz_coin" : "other_provider");
  if (notHere) return notHere;
  return advertiserRoute(request, async ({ db, userId, email, body }) => {
    if (!email) throw new AdApplicationError("payment_not_started", 400);
    // Rest of the world pays from the Frenz Coin wallet (funded with crypto). Africa pays with Korapay — only once the
    // server's own location check agrees with the pick.
    // no pick is fine only for a campaign the free credit covers in full (the payment start refuses anything else)
    const region = parsePaymentRegion(body.region);
    const where = region === "africa" ? africaCheckout(request.headers, region) : null;
    if (where && !where.ok) throw new AdApplicationError(where.code, where.status);
    const r = await createAdCampaignPayment(db, {
      userId,
      email,
      campaignId: str(body.campaignId, 64),
      quoteId: str(body.quoteId, 64),
      rail: region === "world" ? "wallet" : region === "africa" ? "bachs" : null,
      africaCountry: where?.ok ? where.country : undefined,
      // Part 6: an extension of a running campaign - the quote says so and the database re-checks it
      extension: body.extension === true,
      inApp: platformOf(request) === "ios",
    });
    if (r.kind === "refused") throw new AdApplicationError(r.code, r.status, r.facts ?? {});
    if (r.kind === "free") return { free: true, campaignId: r.campaignId };
    return r.kind === "redirect" ? { url: r.url, reference: r.reference } : { verifying: true, reference: r.reference };
  });
}
