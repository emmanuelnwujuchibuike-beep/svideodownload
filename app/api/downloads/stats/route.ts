import { NextResponse } from "next/server";

import { getDownloadStats } from "@/lib/downloads/public-count";

export const runtime = "nodejs";
/* force-dynamic and no-store: never an old count (owner, 2026-12-04: "it shouldn't cache old download count"). */
export const dynamic = "force-dynamic";

/**
 * GET /api/downloads/stats — the count beside the paste box and its sheet (owner, 2026-12-04): the total, the
 * last 24 hours, 7 and 30 days, the top platforms and the last 24 hours by hour. The same answer for everyone; no cookie
 * read. Every figure counts files. While the admin's Sample switch is on every figure is ×10 and `sample: true` — the
 * page labels it. A failure answers 503 and the page keeps the number it already has.
 */
export async function GET() {
  try {
    const stats = await getDownloadStats();
    if (!stats) return NextResponse.json(null, { status: 503, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json(stats, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[downloads/stats] failed", { error: String(e).slice(0, 200) });
    return NextResponse.json(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
