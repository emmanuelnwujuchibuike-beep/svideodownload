import { NextResponse } from "next/server";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { evidenceUrl } from "@/lib/store/fundings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/admin/store/fundings/:id — a 5-minute link to the top-up's evidence (private bucket). */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const url = await evidenceUrl(id);
  return url ? NextResponse.json({ url }, { headers: { "cache-control": "private, no-store" } }) : NextResponse.json({ error: "No evidence attached." }, { status: 404 });
}
