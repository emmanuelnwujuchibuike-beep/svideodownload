import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { ENQUIRY_STATUSES } from "@/lib/ads-site/enquiry";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Admin → Ads → Ad enquiries (0340): the applications and business enquiries sent from ad.frenzsave.com.
 *
 * GET   ?status=new|…|all&kind=application|contact|all   the latest 200, newest first, with counts by status
 * PATCH { id, status?, admin_note? }                     move one along, or note what was agreed
 *
 * Admins only. The table is closed to the browser; this route reads it with the service key. ip_hash is never sent.
 */
const COLUMNS = "id, kind, status, business_name, contact_name, email, website, category, budget, countries, placements, duration, message, admin_note, created_at, updated_at";

export async function GET(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? "open";
  const kind = url.searchParams.get("kind") ?? "all";
  const db = createAdminClient();
  try {
    let q = db.from("ad_enquiries").select(COLUMNS).order("created_at", { ascending: false }).limit(200);
    if (status === "open") q = q.in("status", ["new", "in_review", "contacted"]);
    else if ((ENQUIRY_STATUSES as readonly string[]).includes(status)) q = q.eq("status", status);
    if (kind === "application" || kind === "contact") q = q.eq("kind", kind);
    const [list, counts] = await Promise.all([q, db.from("ad_enquiries").select("status").limit(5000)]);
    if (list.error) throw list.error;
    const byStatus: Record<string, number> = {};
    for (const r of (counts.data ?? []) as { status: string }[]) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    return NextResponse.json({ enquiries: list.data ?? [], counts: byStatus }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[admin/ads/enquiries] load failed", { error: String((e as { message?: string })?.message ?? e).slice(0, 200) });
    return NextResponse.json({ error: "Couldn't load the enquiries. Migration 0340 may not be applied yet." }, { status: 503 });
  }
}

const patchSchema = z
  .object({
    id: z.string().uuid(),
    status: z.enum(ENQUIRY_STATUSES).optional(),
    admin_note: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

export async function PATCH(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (parsed.data.status === undefined && parsed.data.admin_note === undefined)) return NextResponse.json({ error: "Nothing valid to save." }, { status: 400 });
  const { id, ...rest } = parsed.data;
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (rest.status !== undefined) patch.status = rest.status;
  if (rest.admin_note !== undefined) patch.admin_note = rest.admin_note ? rest.admin_note : null;
  try {
    const { data, error } = await createAdminClient().from("ad_enquiries").update(patch).eq("id", id).select("id").maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: "That enquiry no longer exists." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[admin/ads/enquiries] save failed", { error: String((e as { message?: string })?.message ?? e).slice(0, 200) });
    return NextResponse.json({ error: "Couldn't save that." }, { status: 503 });
  }
}
