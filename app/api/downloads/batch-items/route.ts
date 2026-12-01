import { NextResponse } from "next/server";

import { getBatchItemCaps } from "@/lib/downloads/batch-items-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
  How many items one download may take at once, per plan (owner 2026-12-01) — the same for every visitor, so it is
  cached at the edge for a minute. The download card asks only when a link has more than one item. The server enforces
  the same numbers (the reward start route for Free, the download route for every plan).
*/
export async function GET() {
  return NextResponse.json(await getBatchItemCaps(), { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
}
