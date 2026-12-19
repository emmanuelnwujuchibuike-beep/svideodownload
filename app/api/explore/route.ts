import { NextResponse } from "next/server";

import { isCategory } from "@/lib/social/categories";
import { getFeed, type FeedSort } from "@/lib/social/feed";
import { matureModeFor } from "@/lib/social/mature";
import { getRequestUser } from "@/lib/auth/request-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/explore?sort=&category=&kind=&window=&limit=&circle=&page= — the discovery feed for a sort/category,
 * powering the instant client-side Explore tabs (no page reload on switch). `kind=video` keeps videos only and
 * `window=week` only the last 7 days' posts (the app's Explore 2.0: video first, "Popular this week"). `limit` 1–48.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const sort: FeedSort = url.searchParams.get("sort") === "recent" ? "recent" : "trending";
  const cat = url.searchParams.get("category");
  const category = cat && isCategory(cat) ? cat : null;
  const k = url.searchParams.get("kind");
  const kind = k === "video" || k === "image" || k === "audio" ? k : null;
  const sinceDays = url.searchParams.get("window") === "week" ? 7 : null;
  const limit = Math.min(48, Math.max(1, Number(url.searchParams.get("limit")) || 24));
  // circle=new: only people outside the viewer's follows and friends; page: the next window of the ranking
  const circle = url.searchParams.get("circle") === "new" ? "new" : null;
  const page = Math.max(0, Math.min(50, Number(url.searchParams.get("page")) || 0));

  let viewerId: string | null = null;
  try {
    // Website cookie or the native app's Bearer token (signed-out visitors still get the trending page).
    viewerId = (await getRequestUser(request))?.id ?? null;
  } catch {
    /* anon */
  }

  // mature posts come covered to the apps unless the viewer turned them on; the website leaves them out
  const posts = await getFeed({ sort, category, viewerId, kind, sinceDays, limit, matureMode: matureModeFor(request), circle, page });
  return NextResponse.json({ posts }, { headers: { "Cache-Control": "private, no-store" } });
}
