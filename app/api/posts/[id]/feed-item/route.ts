import { NextResponse } from "next/server";

import { getFeedItemById } from "@/lib/social/home-feed";
import { getRequestUser } from "@/lib/auth/request-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/posts/:id/feed-item — the FULL `FeedItem` shape (not the compact
 * chat-embed preview `GET /api/posts/:id` returns) so a grid tile (Explore/
 * Profile/Search/Saved — components/social/post-grid.tsx) can open the SAME
 * instant client-side viewer the Home feed uses (ImageViewer/ReelsFeed/
 * PostViewer) instead of navigating to `/p/[id]` — owner: "the images in
 * feed enters another page before opening, i want it to open instantly."
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });

  // Website cookie or the native app's Bearer token. The apps never open a post marked sensitive (as in their feed).
  const user = await getRequestUser(request);
  const client = request.headers.get("x-client");
  const item = await getFeedItemById(id, user?.id ?? null, { safeOnly: client === "ios" || client === "android" });
  if (!item) return NextResponse.json({ error: "Not found." }, { status: 404 });

  return NextResponse.json({ item }, { headers: { "Cache-Control": "private, no-store" } });
}
