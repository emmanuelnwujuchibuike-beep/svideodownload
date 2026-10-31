import { createHash } from "node:crypto";

import { after, NextResponse } from "next/server";
import { z } from "zod";

import { TITLE_MAX_CHARS } from "@/lib/downloads/title";
import { getHomeFeed, type HomeFeedSort } from "@/lib/social/home-feed";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { ingestPostToStream } from "@/lib/media/stream-ingest";
import { clampedString } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SORTS: HomeFeedSort[] = ["for_you", "following", "recent", "trending"];

/**
 * GET /api/reels?sort=&offset=&limit=&seed=&exclude= — the Reels product's OWN
 * paginated feed: exclusively `format = 'reel'` posts (never text/photo feed
 * content), with its own cache keys. Same envelope as /api/home-feed so the
 * deck client is shared.
 *
 * `seed` — this open's reshuffle token (owner: "it should reshuffle every
 * open"). ONE value per open, reused for every page of it: the feed is offset
 * paginated, so pages that disagree about the order skip some clips and repeat
 * others. See `getHomeFeed`.
 *
 * `exclude` — comma-separated post ids this device has already watched
 * ("never show one video twice every open"). A preference, not a filter: the
 * loader drops it rather than hand back an empty deck.
 */
export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const sortParam = sp.get("sort") as HomeFeedSort | null;
  const sort: HomeFeedSort = sortParam && SORTS.includes(sortParam) ? sortParam : "for_you";
  const offset = Math.max(0, Number(sp.get("offset") ?? 0) || 0);
  const limit = Math.min(24, Math.max(1, Number(sp.get("limit") ?? 12) || 12));
  // Same sanitising as /api/home-feed: the seed lands in a cache key, so it is
  // reduced to a safe alphabet and a bounded length rather than trusted. The
  // worst a truncation can do is make two opens collide on one arrangement.
  const seed = (sp.get("seed") ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || undefined;
  /*
    The exclusion list is attacker-controlled in shape but not in consequence —
    it can only ever REMOVE the sender's own results. Still bounded on both axes
    (ids are UUIDs; 80 is what the client sends) so a hostile 2MB query string
    cannot turn into a 2MB Set and a 400-row × 100k-entry filter.
  */
  const exclude = (sp.get("exclude") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^[0-9a-fA-F-]{36}$/.test(s))
    .slice(0, 80);

  let viewerId: string | null = null;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    viewerId = user?.id ?? null;
  } catch {
    /* anon */
  }

  const page = await getHomeFeed({
    viewerId,
    sort,
    offset,
    limit,
    format: "reel",
    seed,
    excludeIds: exclude.length ? exclude : undefined,
    // 0187: ?content=ai → AI Reels (Frenz AI videos only)
    contentType: sp.get("content") === "ai" ? "ai_video" : undefined,
  });
  /*
    🔴 A seeded or excluded response is PER-DEVICE and must never sit in a shared
    edge cache. Both values are in the URL so they are part of the cache key
    already, but an anon request with `s-maxage` would still let one visitor's
    "already watched" deck be served to the next visitor who happened to send the
    same list — and, more likely, would pin one seed's arrangement at the edge
    for 20 seconds of opens that each minted a fresh one. Personalised inputs get
    a private response.
  */
  const personalised = Boolean(viewerId || seed || exclude.length);
  const cacheControl = personalised
    ? "private, max-age=0, must-revalidate"
    : "public, s-maxage=20, stale-while-revalidate=90";
  return NextResponse.json(page, { headers: { "Cache-Control": cacheControl } });
}

const schema = z.object({
  mediaUrl: z.string().url().max(2048),
  mediaKind: z.enum(["video", "audio", "image"]).default("video"),
  // a downloaded post's full caption: shortened to 300, never a reason to refuse publishing (lib/downloads/title.ts)
  title: clampedString(TITLE_MAX_CHARS, z.string().min(1)),
  thumbnailUrl: z.string().url().max(2048).nullable().optional(),
  sourceUrl: z.string().url().max(2048).nullable().optional(),
});

/**
 * POST /api/reels — publish an uploaded/downloaded media file as a public post
 * (Reel) backed by a stored `media_url`, so anyone — free users included — can
 * watch it online in-app without downloading or visiting the source platform.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid post." }, { status: 400 });
  const { mediaUrl, mediaKind, title, thumbnailUrl, sourceUrl } = parsed.data;

  const admin = createAdminClient();
  // `is_suspended` only — a hidden account (0082) still publishes normally; only
  // its audience is narrowed, to friends, by the feed/profile read filters.
  const { data: prof } = await admin.from("profiles").select("handle, is_suspended").eq("id", user.id).maybeSingle();
  if (!prof?.handle) return NextResponse.json({ error: "Set a username before publishing." }, { status: 403 });
  if (prof.is_suspended) return NextResponse.json({ error: "Your account can't publish." }, { status: 403 });

  const src = sourceUrl ?? mediaUrl;
  const hash = createHash("sha256").update(mediaUrl).digest("hex");
  const base = {
    publisher_id: user.id,
    source_url: src,
    source_url_hash: hash,
    platform: "frenz",
    media_kind: mediaKind,
    title: title.slice(0, 300),
    media_url: mediaUrl,
    thumbnail_url: thumbnailUrl ?? null,
    visibility: "public",
    status: "published",
  };
  // Published through the Reels product → stamped as a reel (column arrives
  // with migration 0031; fall back to a plain insert until it's applied).
  let { data, error } = await admin.from("posts").insert({ ...base, format: "reel" }).select("id").maybeSingle();
  if (error?.code === "42703") {
    ({ data, error } = await admin.from("posts").insert(base).select("id").maybeSingle());
  }

  if (error) {
    if (error.code === "23505") return NextResponse.json({ error: "You've already published this." }, { status: 409 });
    return NextResponse.json({ error: "Couldn't publish." }, { status: 500 });
  }
  // every published reel plays through Stream — after the response, so publishing is never slower (lib/media/stream-ingest.ts)
  const postId = data?.id as string | undefined;
  if (postId) after(() => ingestPostToStream(postId).then(() => undefined, () => undefined));
  return NextResponse.json({ ok: true, postId: postId ?? null });
}
