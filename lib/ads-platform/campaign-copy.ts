import "server-only";

import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { AdApplicationError, ensureAdvertiser, PUBLIC_BUCKET } from "./advertiser-server";

/**
 * "Run again" (owner, 2026-11-06): a finished campaign becomes a new DRAFT with the same slot, length, targeting, words and
 * link. Nothing is charged or published here: the draft goes through the same review, price, payment and checks as any new
 * campaign. The creative's file is copied, because a path belongs to one creative (housekeeping removes it with that
 * creative). If the file can't be copied, the draft simply asks for an upload.
 */
export async function copyCampaign(db: SupabaseClient, userId: string, campaignId: string): Promise<{ campaignId: string }> {
  const { data: src } = await db
    .from("ad_campaigns")
    .select("id, name, brand_name, placement_id, duration_id, target_pages, target_locations, pricing_model, target_views, advertisers!inner(user_id, display_name)")
    .eq("id", campaignId)
    .maybeSingle();
  const row = src as unknown as {
    id: string; name: string; brand_name: string | null; placement_id: string; duration_id: string; target_pages: string[]; target_locations: unknown; pricing_model: string | null; target_views: number | null;
    advertisers: { user_id: string; display_name: string | null };
  } | null;
  if (!row || row.advertisers.user_id !== userId) throw new AdApplicationError("not_found", 404);

  const advertiser = await ensureAdvertiser(db, userId, row.brand_name ?? row.advertisers.display_name);
  if (advertiser.status !== "active") throw new AdApplicationError("advertiser_not_active", 403);

  const id = randomUUID();
  const { error } = await db.from("ad_campaigns").insert({
    id, application_id: id, advertiser_id: advertiser.id, name: row.name, brand_name: row.brand_name, placement_id: row.placement_id, duration_id: row.duration_id,
    target_pages: row.target_pages, target_locations: row.target_locations ?? [], pricing_model: row.pricing_model ?? "fixed_period", target_views: row.target_views, copied_from: row.id, status: "draft",
  });
  if (error) throw new Error(`ad_campaigns copy: ${error.message}`);

  const { data: creatives } = await db.from("ad_creatives").select("*").eq("campaign_id", row.id).eq("status", "active").order("created_at", { ascending: false }).limit(1);
  const cr = creatives?.[0] as Record<string, unknown> | undefined;
  if (cr) await copyCreative(db, cr, id).catch((e: unknown) => console.warn("[ads-platform] creative not copied, the draft asks for an upload", { error: String(e).slice(0, 160) }));
  return { campaignId: id };
}

async function copyCreative(db: SupabaseClient, cr: Record<string, unknown>, campaignId: string): Promise<void> {
  const { id: _id, campaign_id: _c, created_at: _ca, updated_at: _ua, ...rest } = cr;
  const newId = randomUUID();
  const oldPath = typeof cr.storage_path === "string" ? cr.storage_path : null;
  let media = {};
  if (oldPath) {
    const ext = /\.[a-z0-9]+$/i.exec(oldPath)?.[0] ?? "";
    const newPath = `${campaignId}/${newId}${ext}`;
    const { error } = await db.storage.from(PUBLIC_BUCKET).copy(oldPath, newPath);
    if (error) throw new Error(error.message);
    const url = db.storage.from(PUBLIC_BUCKET).getPublicUrl(newPath).data.publicUrl;
    // a transcoded video is served from Stream, not from this path: its address stays
    media = { storage_path: newPath, ...(typeof cr.media_url === "string" && cr.media_url.includes(oldPath) ? { media_url: url } : {}) };
  }
  const { error } = await db.from("ad_creatives").insert({ ...rest, ...media, id: newId, campaign_id: campaignId, status: "active" });
  if (error) throw new Error(error.message);
}
