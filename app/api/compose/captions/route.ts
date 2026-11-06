import { composeRoute, num, uuidOk } from "@/lib/compose/route";
import { suggestCaptions } from "@/lib/compose/rules";
import { ComposeError } from "@/lib/compose/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/compose/captions { draftId, seed? } — three caption ideas (playful, story, question).
 *
 * Owner, 2026-11-06: no AI model, "use an already made automated prompt". The ideas are written templates filled with
 * what this post really has: its place, its feeling, and the hashtags this member already uses most. A new `seed` gives a
 * different set ("Regenerate").
 */
export function POST(request: Request) {
  return composeRoute(
    request,
    async ({ db, userId, body }) => {
      if (!uuidOk(body.draftId)) throw new ComposeError("bad_request", 400, "Invalid draft.");
      const { data: draft } = await db.from("post_drafts").select("fields").eq("id", body.draftId).eq("owner_id", userId).maybeSingle();
      if (!draft) throw new ComposeError("not_found", 404, "That draft is gone.");
      const f = (draft.fields ?? {}) as { caption?: string; locationId?: string | null; feeling?: string | null };
      const [{ data: place }, { count: items }, { data: used }] = await Promise.all([
        f.locationId ? db.from("locations").select("name").eq("id", f.locationId).maybeSingle() : Promise.resolve({ data: null }),
        db.from("post_draft_media").select("id", { count: "exact", head: true }).eq("draft_id", body.draftId),
        db.from("post_hashtags").select("hashtags!inner(tag), posts!inner(publisher_id)").eq("posts.publisher_id", userId).order("created_at", { ascending: false }).limit(60),
      ]);
      const counts = new Map<string, number>();
      for (const r of (used ?? []) as unknown as { hashtags: { tag: string } }[]) counts.set(r.hashtags.tag, (counts.get(r.hashtags.tag) ?? 0) + 1);
      const tags = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => t);
      return {
        captions: suggestCaptions(
          { caption: f.caption, place: (place as { name?: string } | null)?.name ?? null, feeling: f.feeling ?? null, kind: (items ?? 0) > 1 ? "photos" : "photo", tags },
          Math.floor(num(body.seed) ?? 0),
        ),
      };
    },
    { bucket: "captions" },
  );
}
