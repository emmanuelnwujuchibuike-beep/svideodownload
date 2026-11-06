import { composeRoute, str, uuidOk } from "@/lib/compose/route";
import { completeMedia, ComposeError } from "@/lib/compose/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/compose/media/complete { mediaId, thumbnailUrl? } — the bytes are up. Checked from storage itself (the object
 * exists and is the size registered), then the item is ready to publish, with a written description until the member
 * writes their own.
 */
export function POST(request: Request) {
  return composeRoute(request, async ({ db, userId, body }) => {
    if (!uuidOk(body.mediaId)) throw new ComposeError("bad_request", 400, "Invalid item.");
    const { data: prof } = await db.from("profiles").select("display_name, handle").eq("id", userId).maybeSingle();
    const author = (prof?.display_name as string | null) || (prof?.handle ? `@${prof.handle as string}` : null);
    return { media: await completeMedia(db, userId, body.mediaId, { thumbnailUrl: str(body.thumbnailUrl, 2048) || null, author }) };
  });
}
