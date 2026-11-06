import { composeRoute, str, uuidOk } from "@/lib/compose/route";
import { ComposeError, discardDraft, latestDraft, openDraft, updateDraft } from "@/lib/compose/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * /api/compose/draft — the post being composed (owner brief 2026-11-06, migration 0326).
 *
 * GET                                  the most recent open draft that holds something, for "Continue your draft?"
 * POST  { clientDraftId }              the draft for this composer session, made once (a retry finds it)
 * PATCH { draftId, fields }            autosave: merge what changed
 * DELETE ?id=                          discard it, and the files it uploaded
 */
export function GET(request: Request) {
  return composeRoute(request, async ({ db, userId }) => ({ draft: await latestDraft(db, userId) }));
}

export function POST(request: Request) {
  return composeRoute(request, async ({ db, userId, body }) => ({ draft: await openDraft(db, userId, str(body.clientDraftId, 64)) }));
}

export function PATCH(request: Request) {
  return composeRoute(
    request,
    async ({ db, userId, body }) => {
      if (!uuidOk(body.draftId)) throw new ComposeError("bad_request", 400, "Invalid draft.");
      const d = await updateDraft(db, userId, body.draftId, body.fields);
      return { ok: true, updatedAt: d.updated_at };
    },
    { bucket: "autosave" },
  );
}

export function DELETE(request: Request) {
  return composeRoute(request, async ({ db, userId, url }) => {
    const id = url.searchParams.get("id");
    if (!uuidOk(id)) throw new ComposeError("bad_request", 400, "Invalid draft.");
    await discardDraft(db, userId, id);
    return { ok: true };
  });
}
