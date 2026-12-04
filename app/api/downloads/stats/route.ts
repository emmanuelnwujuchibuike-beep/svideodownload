import { NextResponse } from "next/server";

import { getDownloadStats } from "@/lib/downloads/public-count";

export const runtime = "nodejs";
/*
  force-dynamic + a CDN header, never `revalidate` (an ISR write per regeneration — the 2026-10-04 bill). The browser
  asks with ?b=<30-second bucket> (lib/downloads/download-stats-model.ts), so the CDN answers every repeat in a bucket
  and a refresh shows new downloads within 30 seconds.
*/
export const dynamic = "force-dynamic";

/**
 * GET /api/downloads/stats?b=<bucket> — the count beside the paste box and its sheet (owner, 2026-12-04): the total, the
 * last 24 hours, 7 and 30 days, the top platforms and the last 24 hours by hour. The same answer for everyone; no cookie
 * read. Every figure counts files. While the admin's Sample switch is on every figure is ×10 and `sample: true` — the
 * page labels it. A failure answers 503 and the page keeps the number it already has.
 */
export async function GET() {
  try {
    const stats = await getDownloadStats();
    if (!stats) return NextResponse.json(null, { status: 503, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json(stats, { headers: { "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=30" } });
  } catch (e) {
    console.error("[downloads/stats] failed", { error: String(e).slice(0, 200) });
    return NextResponse.json(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
