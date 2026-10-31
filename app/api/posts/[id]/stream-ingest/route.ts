import { NextResponse } from "next/server";

import { getRequestUser } from "@/lib/auth/request-user";
import { ingestPostToStream } from "@/lib/media/stream-ingest";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/posts/:id/stream-ingest — owner-only, best-effort. Pulls a published
 * video into Cloudflare Stream (adaptive HLS: auto quality ladder, AV1/H.265/H.264,
 * global edge) and stores the returned uid on the post, so the reel plays via ABR
 * instead of downloading the whole MP4. Fully additive:
 *   - No Stream credentials → 200 { ok:false, skipped:"stream-disabled" }, no-op.
 *   - Already ingested → returns the existing uid.
 *   - Non-frenz (external) sources with no stored MP4 are skipped (nothing to pull).
 * The original R2/MP4 stays as the archival + fallback source.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ ok: false, error: "Bad id." }, { status: 400 });

  const me = await getRequestUser(request);
  if (!me) return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 });

  const db = createAdminClient();
  const { data: post } = await db.from("posts").select("publisher_id").eq("id", id).maybeSingle();
  if (!post) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
  if (post.publisher_id !== me.id) return NextResponse.json({ ok: false, error: "Not allowed." }, { status: 403 });

  const r = await ingestPostToStream(id);
  if (r.ok) return NextResponse.json({ ok: true, uid: r.uid });
  if ("skipped" in r) return NextResponse.json({ ok: false, skipped: r.skipped });
  return NextResponse.json({ ok: false, error: r.error }, { status: 503 });
}
