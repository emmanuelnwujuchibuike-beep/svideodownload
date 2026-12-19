import "server-only";

import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { sanitizeText, TEXT_LIMITS } from "./application";
import { AdApplicationError, ensureAdvertiser, loadCatalog, submitApplication } from "./advertiser-server";
import { moderateCreative } from "./creative-moderation";
import { everywherePlacements, playSeconds, promoteHeadline, promoteProblem, splitTarget, type PromotablePost } from "./promote-rules";
import { ADVERTISING_RULES_VERSION } from "./rules";
import { normalizeTargets } from "./targeting";
import type { PricingModel } from "./views-pricing";
import { SITE_URL } from "@/lib/site";

/**
 * Promote a post (owner, 2026-12-19 — promote-rules.ts has the words): the member picks one of their posts, a period
 * or a number of views, where it may show and how to pay. The post's own photo or video IS the ad, in every placement
 * that fits it — nothing is uploaded again. Migration 0363 prices it as one Everywhere price.
 *
 * Built on the existing application (one campaign per placement, application_id) and the existing submit, quote and
 * payment. The one thing an Everywhere application does differently: each campaign has its OWN creative (its own
 * format), made here from the post, where an uploaded ad copies one creative to every campaign.
 */

type Db = SupabaseClient;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const refuse = (code: string, status = 400, facts: Record<string, unknown> = {}): never => {
  throw new AdApplicationError(code, status, facts);
};
const POST_FIELDS = "id, publisher_id, platform, status, visibility, audience, media_kind, media_url, thumbnail_url, media_width, media_height, duration_sec, title, is_nsfw, nsfw_locked, archived_at, scheduled_at";

export interface EverywhereMenu {
  enabled: boolean;
  currency: string;
  periods: { duration_id: string; name: string; days: number; currency: string; price_minor: number }[];
  views: { rate_per_1000_minor: number; min: number; max: number; step: number; periods: { duration_id: string; name: string; days: number }[] } | null;
}

export interface PromoteMenu {
  post: { id: string; kind: "video" | "image"; thumbnailUrl: string | null; caption: string; durationSec: number | null };
  /** null when it can be promoted; else the reason (promote-rules PROMOTE_PROBLEM_TEXT) */
  problem: string | null;
  menu: EverywhereMenu;
  /** where it would show */
  placements: { code: string; name: string; playSeconds: number | null }[];
}

async function loadPost(db: Db, postId: string): Promise<PromotablePost & Record<string, unknown>> {
  if (!UUID.test(postId)) return refuse("post_not_found", 404);
  const { data, error } = await db.from("posts").select(POST_FIELDS).eq("id", postId).maybeSingle();
  if (error || !data) return refuse("post_not_found", 404);
  return data as PromotablePost & Record<string, unknown>;
}

async function everywhereMenu(db: Db): Promise<EverywhereMenu> {
  const { data, error } = await db.rpc("ad_everywhere_catalog");
  // a database without 0363: nothing is for sale
  if (error || !data) return { enabled: false, currency: "USD", periods: [], views: null };
  const m = data as EverywhereMenu;
  return { ...m, periods: (m.periods ?? []).map((p) => ({ ...p, price_minor: Number(p.price_minor), days: Number(p.days) })) };
}

/** What the Promote screen shows for one post: can it be promoted, where would it show, and the Everywhere menu. */
export async function promoteMenu(db: Db, userId: string, postId: string): Promise<PromoteMenu> {
  const post = await loadPost(db, postId);
  if (post.publisher_id !== userId) refuse("post_not_found", 404);
  const [cat, menu] = await Promise.all([loadCatalog(db), everywhereMenu(db)]);
  const kind = post.media_kind === "image" ? "image" : "video";
  const seconds = typeof post.duration_sec === "number" ? post.duration_sec : null;
  return {
    post: { id: String(post.id), kind, thumbnailUrl: (post.thumbnail_url as string | null) ?? (kind === "image" ? post.media_url : null), caption: String(post.title ?? ""), durationSec: seconds },
    problem: promoteProblem(post, userId),
    menu,
    placements: everywherePlacements(cat, kind).map((p) => ({ code: p.code, name: p.name, playSeconds: kind === "video" ? playSeconds(seconds, p.maxSeconds) : null })),
  };
}

export interface PromoteInput {
  postId: string;
  pricingModel: PricingModel;
  durationId: string;
  targetViews: number | null;
  targetLocations?: unknown;
}

/**
 * Make the Everywhere application for a post: a campaign in every placement that fits it, each with a creative made
 * from the post. Returns the application's first campaign — what submit and payment take, as for any application.
 */
export async function createPromotion(db: Db, userId: string, input: PromoteInput): Promise<{ campaignId: string; placements: string[] }> {
  const post = await loadPost(db, input.postId);
  const problem = promoteProblem(post, userId);
  if (problem) refuse(`promote_${problem}`, problem === "not_yours" ? 404 : 400);
  const [cat, menu] = await Promise.all([loadCatalog(db), everywhereMenu(db)]);
  if (!cat.settings.ads_enabled || !cat.settings.applications_open) refuse("applications_closed", 409);
  if (!menu.enabled) refuse("everywhere_disabled", 409);
  if (input.pricingModel === "views_based") {
    if (!menu.views) refuse("views_not_offered");
    if (!menu.views!.periods.some((p) => p.duration_id === input.durationId)) refuse("duration_unavailable");
    const t = input.targetViews ?? 0;
    if (t < menu.views!.min || t > menu.views!.max || t % menu.views!.step !== 0) refuse("target_invalid", 400, { min: menu.views!.min, max: menu.views!.max, step: menu.views!.step });
  } else if (!menu.periods.some((p) => p.duration_id === input.durationId)) refuse("duration_unavailable");

  const kind = post.media_kind === "image" ? "image" : "video";
  // full placements are left out now, so the member never pays for one that can't show it (submit checks again)
  let places = everywherePlacements(cat, kind);
  const { data: avail } = await db.rpc("ad_slot_availability");
  const rows = (avail as { placements?: { code: string; capacity: number; taken: number }[] } | null)?.placements ?? [];
  places = places.filter((p) => {
    const a = rows.find((x) => x.code === p.code);
    return !a || a.capacity <= 0 || a.taken < a.capacity;
  });
  if (!places.length) refuse("no_placement_fits", 409);
  const { data: pls } = await db.from("ad_placements").select("id, code").in("code", places.map((p) => p.code));
  const idOf = new Map(((pls ?? []) as { id: string; code: string }[]).map((p) => [p.code, p.id]));
  places = places.filter((p) => idOf.has(p.code));
  if (!places.length) refuse("no_placement_fits", 409);

  const { data: prof } = await db.from("profiles").select("display_name, handle").eq("id", userId).maybeSingle();
  const brand = sanitizeText(String(prof?.display_name || (prof?.handle ? `@${prof.handle}` : "")), TEXT_LIMITS.businessName) || "Frenz creator";
  const advertiser = await ensureAdvertiser(db, userId, brand);
  if (advertiser.status !== "active") refuse("advertiser_not_active", 403);

  // the draft limit, counted in applications: one Everywhere promotion is many campaigns but one thing the member made
  const { data: open } = await db.from("ad_campaigns").select("id, application_id").eq("advertiser_id", advertiser.id).in("status", ["draft", "awaiting_payment"]);
  const openApps = new Set(((open ?? []) as { id: string; application_id: string | null }[]).map((r) => r.application_id ?? r.id));
  const { data: s } = await db.from("ad_platform_settings").select("max_open_drafts").limit(1);
  if (openApps.size >= Number(s?.[0]?.max_open_drafts ?? 10)) refuse("too_many_drafts", 409);

  const caption = String(post.title ?? "");
  const headline = promoteHeadline(caption, TEXT_LIMITS.headline) || brand;
  const name = sanitizeText(`Promote: ${headline}`, TEXT_LIMITS.name) || "Promoted post";
  const appId = randomUUID();
  const ids = places.map((_, i) => (i === 0 ? appId : randomUUID()));
  const targets = input.pricingModel === "views_based" ? splitTarget(ids, input.targetViews!) : null;
  const campaigns = places.map((p, i) => ({
    id: ids[i]!,
    application_id: appId,
    advertiser_id: advertiser.id,
    name,
    placement_id: idOf.get(p.code)!,
    duration_id: input.durationId,
    status: "draft",
    pricing_model: input.pricingModel === "views_based" ? "views_based" : "fixed_period",
    target_views: targets ? targets.get(ids[i]!)! : null,
    bundle: "everywhere",
    bundle_target_views: input.pricingModel === "views_based" ? input.targetViews : null,
    promoted_post_id: String(post.id),
    brand_name: brand,
  }));
  const { error } = await db.from("ad_campaigns").insert(campaigns);
  if (error) {
    // a database without 0363 has no bundle column: nothing is for sale yet
    if (/bundle|promoted_post_id/.test(error.message)) refuse("everywhere_disabled", 409);
    throw new Error(`ad_campaigns insert: ${error.message}`);
  }
  if (input.targetLocations !== undefined) {
    const t = normalizeTargets(input.targetLocations);
    const { error: tErr } = await db.from("ad_campaigns").update({ target_locations: t }).eq("application_id", appId);
    if (tErr && t.length) refuse("targeting_unavailable", 503);
  }

  // the post's words and picture through the same content check as an upload (the post passed its own at publish)
  const thumb = (post.thumbnail_url as string | null) ?? (kind === "image" ? post.media_url : null);
  const moderation = await moderateCreative({ imageUrl: thumb ?? undefined, texts: [headline], videoWithoutPoster: kind === "video" && !thumb });
  if (moderation.status === "rejected") {
    await db.from("ad_campaigns").update({ status: "cancelled" }).eq("application_id", appId);
    refuse("content_rejected", 400);
  }
  const destination = `${SITE_URL}/p/${post.id}`;
  const now = new Date().toISOString();
  const seconds = typeof post.duration_sec === "number" ? post.duration_sec : null;
  const creatives = places.map((p, i) => {
    const play = kind === "video" ? playSeconds(seconds, p.maxSeconds) : null;
    return {
      id: randomUUID(),
      campaign_id: ids[i]!,
      format_code: p.formatCode,
      media_type: kind,
      mime_type: null,
      storage_path: null,
      media_url: post.media_url,
      thumbnail_url: thumb,
      width: (post.media_width as number | null) ?? null,
      height: (post.media_height as number | null) ?? null,
      // the serving check compares this with the format's limit: what plays here, never the post's full length
      duration_seconds: play,
      file_size_bytes: null,
      destination_url: destination,
      headline,
      description: null,
      status: "active",
      validation_status: "valid",
      validation_errors: [],
      validated_at: now,
      url_validation_status: "valid",
      url_validated_at: now,
      post_id: String(post.id),
      play_seconds: play,
    };
  });
  const { error: cErr } = await db.from("ad_creatives").insert(creatives);
  if (cErr) {
    await db.from("ad_campaigns").update({ status: "cancelled" }).eq("application_id", appId);
    throw new Error(`ad_creatives insert: ${cErr.message}`);
  }
  await db.from("ad_creatives").update({ moderation_status: moderation.status, moderation_labels: moderation.labels, moderated_at: now }).in("id", creatives.map((c) => c.id));
  return { campaignId: appId, placements: places.map((p) => p.code) };
}

/**
 * Lock the price: the existing submit, with the post's link and words. The member accepted the Advertising Rules on
 * the Promote screen. Returns the locked quote that payment takes.
 */
export async function submitPromotion(db: Db, userId: string, input: { campaignId: string; rulesAccepted: boolean; rulesVersion: string; deviceId?: string | null }) {
  if (!UUID.test(input.campaignId)) refuse("not_found", 404);
  const { data: head } = await db.from("ad_campaigns").select("id, bundle, promoted_post_id, name, brand_name").eq("id", input.campaignId).maybeSingle();
  if (!head || head.bundle !== "everywhere" || !head.promoted_post_id) refuse("not_found", 404);
  const { data: cr } = await db.from("ad_creatives").select("headline").eq("campaign_id", input.campaignId).eq("status", "active").limit(1).maybeSingle();
  return submitApplication(db, userId, {
    campaignId: input.campaignId,
    rulesAccepted: input.rulesAccepted,
    rulesVersion: input.rulesVersion || ADVERTISING_RULES_VERSION,
    name: String(head!.name ?? "Promoted post"),
    businessName: String(head!.brand_name ?? "Frenz creator"),
    headline: (cr?.headline as string | null) ?? undefined,
    destinationUrl: `${SITE_URL}/p/${head!.promoted_post_id}`,
    deviceId: input.deviceId ?? null,
  });
}
