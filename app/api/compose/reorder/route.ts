import { composeRoute, uuidOk } from "@/lib/compose/route";
import { ComposeError, reorderMedia } from "@/lib/compose/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/compose/reorder { draftId, order: mediaId[] } — the full new order, saved in one transaction. */
export function POST(request: Request) {
  return composeRoute(request, async ({ db, userId, body }) => {
    if (!uuidOk(body.draftId)) throw new ComposeError("bad_request", 400, "Invalid draft.");
    const raw = Array.isArray(body.order) ? (body.order as unknown[]) : [];
    const order = raw.filter(uuidOk);
    if (!order.length || order.length !== raw.length) throw new ComposeError("bad_request", 400, "Invalid order.");
    await reorderMedia(db, userId, body.draftId, order);
    return { ok: true };
  });
}
