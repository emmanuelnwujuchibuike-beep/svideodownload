import { advertiserRoute, str } from "@/lib/ads-platform/advertiser-route";
import { createLinkCreative, slideshowInput, uploadTicket } from "@/lib/ads-platform/advertiser-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/ads/advertiser/upload — a signed PUT target for the creative (and
 * its poster, for a video) in the PRIVATE staging bucket. Moves no bytes: the
 * browser uploads straight to Supabase Storage. The declared type and size are
 * checked here only to refuse early — /finalize decides on the real bytes.
 *
 * 0337: `mediaType: "link"` with a `url` is a website-only Apps Studio ad — no
 * upload: the server reads the site's own preview and the creative is ready at once.
 */
export function POST(request: Request) {
  return advertiserRoute(request, ({ db, userId, body }) =>
    str(body.mediaType, 16) === "link"
      ? createLinkCreative(db, userId, { campaignId: str(body.campaignId, 64), url: str(body.url, 2048) })
      : uploadTicket(db, userId, {
          campaignId: str(body.campaignId, 64),
          mediaType: str(body.mediaType, 16),
          mimeType: str(body.mimeType, 64),
          sizeBytes: typeof body.sizeBytes === "number" ? body.sizeBytes : -1,
          // 0334: a slideshow's other slides and its track
          ...slideshowInput(body),
        }),
  );
}
