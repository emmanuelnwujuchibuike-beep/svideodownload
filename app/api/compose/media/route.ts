import { composeRoute, num, str, uuidOk } from "@/lib/compose/route";
import type { MediaKind } from "@/lib/compose/rules";
import { ComposeError, registerMedia, removeMedia, updateMedia } from "@/lib/compose/server";
import { composeMediaLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * /api/compose/media — one photo, video or GIF of a draft.
 *
 * POST   { draftId, kind, mime, sizeBytes, width?, height?, durationMs? }   add it, checked against the limits:
 *        { media, upload }, where upload is one PUT link, or resumable pieces for a big video
 * PATCH  { mediaId, edits?, altText?, peopleTags?, coverUrl?, thumbnailUrl? }   non-destructive edits and details
 * DELETE ?id=                                                                 remove it and its file
 */
export function POST(request: Request) {
  return composeRoute(
    request,
    async ({ db, userId, body }) => {
      if (!uuidOk(body.draftId)) throw new ComposeError("bad_request", 400, "Invalid draft.");
      const kind: MediaKind = body.kind === "video" || body.kind === "gif" ? body.kind : "image";
      return registerMedia(db, userId, body.draftId, {
        kind,
        mime: str(body.mime, 64),
        sizeBytes: num(body.sizeBytes) ?? 0,
        width: num(body.width),
        height: num(body.height),
        durationMs: num(body.durationMs),
      });
    },
    { limiter: composeMediaLimiter, bucket: "media" },
  );
}

export function PATCH(request: Request) {
  return composeRoute(
    request,
    async ({ db, userId, body }) => {
      if (!uuidOk(body.mediaId)) throw new ComposeError("bad_request", 400, "Invalid item.");
      const pick = (k: string) => (k in body ? body[k] : undefined);
      return {
        media: await updateMedia(db, userId, body.mediaId, {
          edits: pick("edits"),
          altText: pick("altText") as string | null | undefined,
          peopleTags: pick("peopleTags"),
          coverUrl: pick("coverUrl") as string | null | undefined,
          thumbnailUrl: pick("thumbnailUrl") as string | null | undefined,
        }),
      };
    },
    { bucket: "autosave" },
  );
}

export function DELETE(request: Request) {
  return composeRoute(request, async ({ db, userId, url }) => {
    const id = url.searchParams.get("id");
    if (!uuidOk(id)) throw new ComposeError("bad_request", 400, "Invalid item.");
    await removeMedia(db, userId, id);
    return { ok: true };
  });
}
