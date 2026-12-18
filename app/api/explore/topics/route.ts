import { NextResponse } from "next/server";

import { getTrendingTags } from "@/lib/social/hashtags";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/explore/topics?limit= — Explore's trending topics: the hashtags people are posting under, filled from the
 * fixed categories, each with its exact count of public posts (lib/social/hashtags.ts). Nothing here is per viewer,
 * and a topic with no posts is never returned.
 */
export async function GET(request: Request) {
  const limit = Math.min(16, Math.max(1, Number(new URL(request.url).searchParams.get("limit")) || 10));
  const topics = await getTrendingTags(limit);
  return NextResponse.json({ topics }, { headers: { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=600" } });
}
