import { NextResponse } from "next/server";

import { getAdminUser } from "@/lib/admin/guard";
import { hasStream } from "@/lib/media/stream";
import { ingestPostToStream } from "@/lib/media/stream-ingest";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * POST /api/admin/stream-backfill — admin-only (Admin → Media → "Send videos to streaming"). Sends a batch of published
 * videos without a Cloudflare Stream copy through the same step every new publish uses (lib/media/stream-ingest.ts), so
 * older reels and posts gain streaming playback without a re-upload. `copyToStream` only QUEUES the pull, so a batch is
 * cheap; call again until `remaining` is 0. The first refusal comes back in `firstError`, in Cloudflare's own words
 * (owner 2026-10-31: no published video had a Stream copy and every refusal had been swallowed).
 */
export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ ok: false, error: "Admins only." }, { status: 403 });
  if (!hasStream) return NextResponse.json({ ok: false, skipped: "stream-disabled", firstError: "Streaming isn't configured on this server (CF_STREAM_ACCOUNT_ID / CF_STREAM_API_TOKEN)." });

  const limit = Math.min(50, Math.max(1, Number(new URL(request.url).searchParams.get("limit")) || 25));
  // Rows skipped on an earlier batch (no pullable file yet) are passed back so the next batch moves on past them.
  const skipIds = (new URL(request.url).searchParams.get("skip") ?? "").split(",").filter((s) => /^[0-9a-f-]{36}$/i.test(s)).slice(0, 500);
  const db = createAdminClient();

  let q = db
    .from("posts")
    .select("id")
    .eq("status", "published")
    .eq("media_kind", "video")
    .is("stream_uid", null)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (skipIds.length) q = q.not("id", "in", `(${skipIds.join(",")})`);
  const { data: rows } = await q;

  let ingested = 0;
  const skipped: string[] = [];
  let firstError: string | null = null;
  for (const p of (rows ?? []) as { id: string }[]) {
    const r = await ingestPostToStream(p.id);
    if (r.ok) ingested += 1;
    else {
      skipped.push(p.id);
      if ("error" in r) {
        firstError ??= r.error;
        // the same refusal for every row (a bad token, a full account) — stop rather than repeat it 25 times
        break;
      }
    }
  }

  const { count: remaining } = await db
    .from("posts")
    .select("id", { head: true, count: "exact" })
    .eq("status", "published")
    .eq("media_kind", "video")
    .is("stream_uid", null);

  return NextResponse.json({ ok: !firstError, ingested, skipped, remaining: remaining ?? 0, firstError });
}
