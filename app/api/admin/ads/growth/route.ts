import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { caseStudySchema, deleteCaseStudy, growthSettingsSchema, loadGrowth, saveCaseStudy, saveGrowthSettings } from "@/lib/ads-platform/admin-growth";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * /api/admin/ads/growth — the small-business settings (migration 0325).
 *
 * GET                  the trial and commission settings, the case studies, house ad counts and trial counts
 * PATCH { settings }   partial: only the fields sent change
 * POST  <case study>   create, or update when it names an id
 * DELETE ?id=          remove a case study
 *
 * Every change regenerates the ad site's pages (ad.frenzsave.com — app/ads-site), which show these.
 */
const refreshPage = () => {
  try {
    revalidatePath("/ads-site", "layout");
  } catch {
    /* the daily regeneration is the backstop */
  }
};

export async function GET() {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  try {
    return NextResponse.json(await loadGrowth(createAdminClient()), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[admin/ads/growth] load failed", { error: String(e).slice(0, 200) });
    return NextResponse.json({ error: "Couldn't load these settings." }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const parsed = z.object({ settings: growthSettingsSchema }).strict().safeParse(await request.json().catch(() => null));
  if (!parsed.success || !Object.keys(parsed.data.settings).length) return NextResponse.json({ error: "Nothing valid to save." }, { status: 400 });
  try {
    await saveGrowthSettings(createAdminClient(), parsed.data.settings);
    refreshPage();
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[admin/ads/growth] save failed", { error: String(e).slice(0, 200) });
    return NextResponse.json({ error: "Couldn't save that. Migration 0325 may not be applied yet." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const parsed = caseStudySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the case study." }, { status: 400 });
  try {
    const id = await saveCaseStudy(createAdminClient(), gate.user.id, parsed.data);
    refreshPage();
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    console.error("[admin/ads/growth] case study failed", { error: String(e).slice(0, 200) });
    return NextResponse.json({ error: "Couldn't save the case study." }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const id = z.string().uuid().safeParse(new URL(request.url).searchParams.get("id"));
  if (!id.success) return NextResponse.json({ error: "Name a case study." }, { status: 400 });
  try {
    await deleteCaseStudy(createAdminClient(), id.data);
    refreshPage();
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Couldn't delete the case study." }, { status: 503 });
  }
}
