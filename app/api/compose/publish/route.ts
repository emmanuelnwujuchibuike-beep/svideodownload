import { composeRoute, uuidOk } from "@/lib/compose/route";
import { ComposeError, publishDraft } from "@/lib/compose/server";
import { composePostLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/compose/publish { draftId } — post it, or schedule it. Exactly once: a double tap or a retry answers with the
 * same post (lib/compose/server.ts `publishDraft`). Answers { postId, status: published | scheduled | processing }.
 * 50 posts a day per member (owner brief 4.7).
 */
export function POST(request: Request) {
  return composeRoute(
    request,
    async ({ db, userId, body }) => {
      if (!uuidOk(body.draftId)) throw new ComposeError("bad_request", 400, "Invalid draft.");
      return publishDraft(db, userId, body.draftId);
    },
    { limiter: composePostLimiter, bucket: "publish" },
  );
}
