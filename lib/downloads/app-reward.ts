import "server-only";

import { loadServingPayload } from "@/lib/ads-platform/server";
import { getUserPlan } from "@/lib/monetization/plan";
import { createAdminClient } from "@/lib/supabase/admin";

import { isPaidPlan } from "./app-free-saves";
import { admobUnitFor, getAppLimits } from "./app-limits";
import { campaignSeconds, decideGrant, pickRewardCampaign, REWARD_MAX_ITEMS, type RewardCampaign, type RewardSessionRow } from "./app-reward-rules";

export * from "./app-reward-rules";

/** The serving payload, kept for a minute (it is the same for everyone and the CDN keeps it for five). */
let payloadCache: { at: number; value: Awaited<ReturnType<typeof loadServingPayload>> | null } | null = null;
async function servingPayload() {
  if (payloadCache && Date.now() - payloadCache.at < 60_000) return payloadCache.value;
  const value = await loadServingPayload(createAdminClient()).catch(() => null);
  payloadCache = { at: Date.now(), value };
  return value;
}

export type RewardStart =
  | { required: false }
  | { required: true; sessionId: string; admobUnit: string | null; campaign: (RewardCampaign & { seconds: number }) | null };

/** POST /api/v1/app/reward/start — one reward session for one Save tap of `items` files. Pro / Business: none needed. */
export async function startReward(userId: string, deviceHash: string | null, items: number, client: string | null): Promise<RewardStart> {
  const [plan, limits] = await Promise.all([getUserPlan(userId), getAppLimits()]);
  if (isPaidPlan(plan) || !limits.rewardAdRequired) return { required: false };
  const admobUnit = admobUnitFor(limits, client);
  const picked = limits.campaignFallback ? pickRewardCampaign(await servingPayload(), Date.now()) : null;
  const campaign = picked ? { ...picked, seconds: campaignSeconds(limits.campaignMinSeconds, picked.duration) } : null;
  const { data, error } = await createAdminClient()
    .from("app_reward_sessions")
    .insert({ user_id: userId, device_hash: deviceHash, items: Math.max(1, Math.min(REWARD_MAX_ITEMS, Math.floor(items) || 1)), campaign_id: campaign?.id ?? null })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "reward session");
  return { required: true, sessionId: data.id as string, admobUnit, campaign };
}

export type RewardComplete = { granted: true; sessionId: string } | { granted: false; reason: string; retryAfter?: number };

/** POST /api/v1/app/reward/complete — what played; grants the session by the rules in app-reward-rules.ts. */
export async function completeReward(userId: string, sessionId: string, claim: { source: string; campaignId?: string | null; seconds?: number | null }): Promise<RewardComplete> {
  const db = createAdminClient();
  const { data: row } = await db
    .from("app_reward_sessions")
    .select("status, source, campaign_id, created_at, expires_at")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!row) return { granted: false, reason: "not_found" };
  const limits = await getAppLimits();
  let minCampaign = limits.campaignMinSeconds;
  if (row.campaign_id) {
    const c = pickCampaignDuration(await servingPayload(), row.campaign_id as string);
    minCampaign = campaignSeconds(limits.campaignMinSeconds, c);
  }
  const v = decideGrant(row as RewardSessionRow, claim, { requireAdmobSsv: limits.requireAdmobSsv, minCampaign, now: Date.now() });
  if (!v.grant) return { granted: false, reason: v.reason, ...(v.retryAfter ? { retryAfter: v.retryAfter } : {}) };
  if (row.status !== "granted") {
    const { error } = await db
      .from("app_reward_sessions")
      .update({ status: "granted", source: v.source, granted_at: new Date().toISOString(), expires_at: new Date(Date.now() + 30 * 60e3).toISOString() })
      .eq("id", sessionId)
      .eq("user_id", userId)
      .eq("status", "started");
    if (error) return { granted: false, reason: "unavailable" };
  }
  return { granted: true, sessionId };
}

function pickCampaignDuration(payload: Awaited<ReturnType<typeof servingPayload>>, campaignId: string): number | null {
  for (const p of Object.values(payload?.placements ?? {})) for (const ad of p.ads) if (ad.c === campaignId && ad.mediaType === "video") return ad.duration;
  return null;
}

/** AdMob's server-side verification passed: grant the session it names (custom_data), for the member it names (user_id). */
export async function grantFromAdmobSsv(sessionId: string, userId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId) || !/^[0-9a-f-]{36}$/i.test(userId)) return false;
  const { data, error } = await createAdminClient()
    .from("app_reward_sessions")
    .update({ status: "granted", source: "admob_ssv", granted_at: new Date().toISOString(), expires_at: new Date(Date.now() + 30 * 60e3).toISOString() })
    .eq("id", sessionId)
    .eq("user_id", userId)
    .eq("status", "started")
    .gt("expires_at", new Date().toISOString())
    .select("id");
  return !error && (data?.length ?? 0) > 0;
}
