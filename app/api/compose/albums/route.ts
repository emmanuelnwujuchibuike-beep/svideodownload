import { composeRoute, str } from "@/lib/compose/route";
import { ComposeError } from "@/lib/compose/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * /api/compose/albums — the member's albums, for the Album chip (owner brief 4.9).
 *
 * GET                 their albums, newest first
 * POST { name }       a new album (name only); a name they already have answers that album
 */
export function GET(request: Request) {
  return composeRoute(request, async ({ db, userId }) => {
    const { data } = await db.from("albums").select("id, name, created_at").eq("owner_id", userId).order("created_at", { ascending: false }).limit(100);
    return { albums: data ?? [] };
  });
}

export function POST(request: Request) {
  return composeRoute(request, async ({ db, userId, body }) => {
    const name = str(body.name, 60).trim().replace(/\s+/g, " ");
    if (name.length < 1 || name.length > 40) throw new ComposeError("validation_failed", 400, "Give the album a name of up to 40 characters.");
    const { count } = await db.from("albums").select("id", { count: "exact", head: true }).eq("owner_id", userId);
    if ((count ?? 0) >= 100) throw new ComposeError("too_many", 400, "You can have up to 100 albums.");
    const { data, error } = await db.from("albums").insert({ owner_id: userId, name }).select("id, name, created_at").single();
    if (error?.code === "23505") {
      const { data: same } = await db.from("albums").select("id, name, created_at").eq("owner_id", userId).ilike("name", name).maybeSingle();
      if (same) return { album: same };
    }
    if (error || !data) throw new Error(`albums insert: ${error?.message}`);
    return { album: data };
  });
}
