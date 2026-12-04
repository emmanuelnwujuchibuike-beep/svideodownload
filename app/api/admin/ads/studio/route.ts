import { NextResponse } from "next/server";
import { z } from "zod";

import { recordConfigChange } from "@/lib/platform/config-audit";
import { requireAdminApi } from "@/lib/admin/require-admin";
import { STUDIO_FORMAT, STUDIO_PLACEMENT } from "@/lib/ads-platform/studio";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * /api/admin/ads/studio — Admin → Ads → Apps Studio (0337, owner 2026-12-03: "Slot Price should be able to be set by
 * admin … the price gets reduced when the slot is filled").
 *
 * GET    the Studio slot: its spots (taken / capacity), its prices per campaign length, the lengths, and the "Studio is
 *        full" percent off All slots. Prices themselves are saved through PUT /api/admin/ads/pricing (the one price path).
 * PATCH  { discountPercent } — 0 to 90. The database switches the discount on only while every Studio spot is taken
 *        (ad_studio_sync, 0337).
 *
 * Before 0337 runs, GET answers `{ ready: false }` and the panel says so.
 */
export async function GET() {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const db = createAdminClient();
  try {
    const [pl, fmt, occ, settings, durations] = await Promise.all([
      db.from("ad_placements").select("id, enabled").eq("code", STUDIO_PLACEMENT).maybeSingle(),
      db.from("ad_formats").select("slot_count, enabled").eq("code", STUDIO_FORMAT).maybeSingle(),
      db.rpc("ad_studio_occupancy"),
      db.from("ad_platform_settings").select("studio_full_discount_percent").eq("id", true).maybeSingle(),
      db.from("ad_durations").select("id, name, duration_days, enabled, sort_order").order("sort_order", { ascending: true }),
    ]);
    if (!pl.data || occ.error || settings.error) return NextResponse.json({ ready: false }, { headers: { "cache-control": "no-store" } });
    const prices = await db.from("ad_pricing_plans").select("duration_id, currency, price_minor, enabled").eq("placement_id", pl.data.id as string);
    const o = (occ.data ?? {}) as { capacity?: number; taken?: number; full?: boolean };
    return NextResponse.json(
      {
        ready: true,
        placementId: pl.data.id,
        placementEnabled: Boolean(pl.data.enabled) && Boolean(fmt.data?.enabled ?? true),
        capacity: Number(o.capacity ?? fmt.data?.slot_count ?? 5),
        taken: Number(o.taken ?? 0),
        full: Boolean(o.full),
        discountPercent: Number((settings.data as { studio_full_discount_percent?: number } | null)?.studio_full_discount_percent ?? 0),
        durations: ((durations.data ?? []) as Record<string, unknown>[]).map((d) => ({ id: d.id as string, name: d.name as string, days: Number(d.duration_days), enabled: Boolean(d.enabled) })),
        prices: ((prices.data ?? []) as Record<string, unknown>[]).map((p) => ({ durationId: p.duration_id as string, currency: p.currency as string, priceMinor: Number(p.price_minor), enabled: Boolean(p.enabled) })),
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    console.error("[admin/ads/studio] load failed", { error: String(e).slice(0, 200) });
    return NextResponse.json({ error: "Couldn't load Apps Studio." }, { status: 503 });
  }
}

const patchSchema = z.object({ discountPercent: z.number().min(0).max(90) }).strict();

export async function PATCH(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a discount between 0% and 90%." }, { status: 400 });
  const db = createAdminClient();
  try {
    const { data: before } = await db.from("ad_platform_settings").select("studio_full_discount_percent").eq("id", true).maybeSingle();
    const { error } = await db
      .from("ad_platform_settings")
      .update({ studio_full_discount_percent: Math.round(parsed.data.discountPercent * 100) / 100, updated_by: gate.user.id, updated_at: new Date().toISOString() })
      .eq("id", true);
    if (error) throw new Error(error.message);
    recordConfigChange({ actorId: gate.user.id, surface: "ad_pricing", targetId: "ad_platform_settings", action: "studio.discount", before: before ?? null, after: parsed.data });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[admin/ads/studio] save failed", { error: String(e).slice(0, 200) });
    return NextResponse.json({ error: "Couldn't save that. Nothing changed." }, { status: 503 });
  }
}
