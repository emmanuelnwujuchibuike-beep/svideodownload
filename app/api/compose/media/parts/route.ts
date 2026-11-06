import { composeRoute, uuidOk } from "@/lib/compose/route";
import { ComposeError, freshPutLink, partLinks } from "@/lib/compose/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/compose/media/parts
 *   { mediaId, parts? }       links for the pieces of a big video still to send: a resumed upload gets links only for
 *                             what storage does not already hold, so a dropped connection costs one piece at most
 *   { mediaId, single: true } a fresh one-PUT link, after the first one expired
 */
export function POST(request: Request) {
  return composeRoute(
    request,
    async ({ db, userId, body }) => {
      if (!uuidOk(body.mediaId)) throw new ComposeError("bad_request", 400, "Invalid item.");
      if (body.single === true) return { uploadUrl: await freshPutLink(db, userId, body.mediaId) };
      const parts = Array.isArray(body.parts) ? body.parts.filter((n): n is number => typeof n === "number").slice(0, 64) : undefined;
      return partLinks(db, userId, body.mediaId, parts);
    },
    { bucket: "parts" },
  );
}
