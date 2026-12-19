import "server-only";

import { createHash, createHmac } from "node:crypto";

import { getUserPlan } from "@/lib/monetization/plan";
import { createAdminClient } from "@/lib/supabase/admin";

import { DEFAULT_APP_LIMITS, getAppLimits, monthKey, nextMonthStart } from "./app-limits";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  APP SAVES: PRO, OR 5 FREE (0359, owner 2026-12-18)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * "On the iOS app, only Pro users can save; free new users only have 5 free saves per account (device)."
 *
 *   - Pro and Business save as their plan allows (the daily limit still applies, as on the website).
 *   - A free member gets APP_FREE_SAVES saves, counted for the account AND the phone together: the app sends a
 *     random id it keeps in the Keychain (X-Frenz-Device), and the server stores only a keyed hash of it. A new
 *     account on the same phone shares the phone's count; the same account on a new phone shares the account's.
 *   - A retry of the same link and format is not a second save.
 *   - Enforced HERE, in GET /api/v1/app/media/file. The app only shows the count.
 *
 * 0365 (owner 2026-12-19): the count is PER MONTH (UTC), the number is the admin's (settings.app_limits, separate from
 * the website's limits), and a free save spends a reward ad (lib/downloads/app-limits-config.ts).
 */
/** The default monthly number, until the admin sets one (admin → App saves & ads). */
export const APP_FREE_SAVES = DEFAULT_APP_LIMITS.freeMonthlySaves;
export const DEVICE_HEADER = "x-frenz-device";
const DEVICE_ID = /^[A-Za-z0-9_-]{16,64}$/;

function key(): string | null {
  return process.env.AI_QUOTE_SIGNING_SECRET?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null;
}

/** A keyed hash of the app's device id, or null when there is none (or no key to hash it with). */
export function appDeviceHash(request: Request, secret: string | null = key()): string | null {
  const raw = request.headers.get(DEVICE_HEADER)?.trim() ?? "";
  if (!secret || !DEVICE_ID.test(raw)) return null;
  return createHmac("sha256", secret).update(`app-device:${raw}`).digest("base64url").slice(0, 43);
}

/** What was saved (the link and the format), hashed: the same save retried counts once. */
export function saveSubject(url: string, formatId: string, kind: string): string {
  return createHash("sha256").update(`${url}|${formatId}|${kind}`).digest("base64url").slice(0, 43);
}

/** The native app (it sends X-Client: ios / android on every request, lib/sdk/transport.ts). */
export const isAppClient = (request: Request) => /^(ios|android)$/.test(request.headers.get("x-client") ?? "");

export const isPaidPlan = (plan: string) => plan === "pro" || plan === "business";

export interface AppSaveAllowance {
  pro: boolean;
  /** this month's free saves (the admin's number) */
  freeLimit: number;
  /** free saves used this month by this account or this phone (0 for Pro) */
  freeUsed: number;
  /** when this month's saves come back (the 1st, 00:00 UTC) */
  resetsAt: string;
  /** a reward ad before each free save */
  rewardAd: boolean;
}

/** For the app's screen only (GET /api/v1/app/config). Fails open to "unknown" = 0 used; the save route decides. */
export async function appSaveAllowance(userId: string, deviceHash: string | null, now: Date = new Date()): Promise<AppSaveAllowance> {
  const [plan, limits] = await Promise.all([getUserPlan(userId), getAppLimits()]);
  const resetsAt = nextMonthStart(now).toISOString();
  if (isPaidPlan(plan)) return { pro: true, freeLimit: limits.freeMonthlySaves, freeUsed: 0, resetsAt, rewardAd: false };
  const db = createAdminClient();
  let q = db.from("app_free_saves").select("id", { count: "exact", head: true }).eq("period", monthKey(now));
  q = deviceHash ? q.or(`user_id.eq.${userId},device_hash.eq.${deviceHash}`) : q.eq("user_id", userId);
  const { count } = await q;
  return { pro: false, freeLimit: limits.freeMonthlySaves, freeUsed: Math.min(limits.freeMonthlySaves, count ?? 0), resetsAt, rewardAd: limits.rewardAdRequired };
}

export type FreeSaveVerdict =
  | { ok: true; pro: boolean }
  | { ok: false; reason: "used_up" | "reward_required" | "unavailable"; limit?: number; resetsAt?: string };

/**
 * The save route's gate. Pro: yes. Free: one of this month's saves is taken (idempotent per link + format + month) and,
 * when the admin requires it, one file of a granted reward ad is spent — in one transaction (claim_app_save_monthly).
 * Fails CLOSED for a free member: if the count can't be checked, the save is refused rather than given away.
 */
export async function claimAppSave(userId: string, deviceHash: string | null, subject: string, reward: string | null = null, now: Date = new Date()): Promise<FreeSaveVerdict> {
  const [plan, limits] = await Promise.all([getUserPlan(userId), getAppLimits()]);
  if (isPaidPlan(plan)) return { ok: true, pro: true };
  const rewardId = reward && /^[0-9a-f-]{36}$/i.test(reward) ? reward : null;
  const { data, error } = await createAdminClient().rpc("claim_app_save_monthly", {
    p_user: userId,
    p_device: deviceHash,
    p_subject: subject,
    p_limit: limits.freeMonthlySaves,
    p_period: monthKey(now),
    p_reward: rewardId,
    p_reward_required: limits.rewardAdRequired,
  });
  if (error) return { ok: false, reason: "unavailable" };
  const r = (data ?? {}) as { ok?: boolean; reason?: string };
  if (r.ok) return { ok: true, pro: false };
  const resetsAt = nextMonthStart(now).toISOString();
  if (r.reason === "used_up") return { ok: false, reason: "used_up", limit: limits.freeMonthlySaves, resetsAt };
  if (r.reason === "reward_required") return { ok: false, reason: "reward_required" };
  return { ok: false, reason: "unavailable" };
}

/** The refusal when this month's saves are used. iPhone: when they come back, never where to buy (App Store 3.1.1). */
export function savesUsedUpMessage(limit: number, resetsAt: string, client: string | null): string {
  const back = new Date(resetsAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const head = limit === 0 ? "Saving in the app is for Pro members." : `You've used this month's ${limit} free save${limit === 1 ? "" : "s"}. They come back on ${back}.`;
  if (client === "ios") return limit === 0 ? "Saving isn't available on this account right now." : head;
  return limit === 0 ? head : `${head} Pro members save without a monthly limit.`;
}

/** @deprecated 0359's fixed sentence; the save route now says the month's (savesUsedUpMessage). */
export const FREE_SAVES_USED_UP = `You've used your free saves. Saving in the app is for Pro members.`;

export const REWARD_REQUIRED_MESSAGE = "Watch the short ad to save this. Pro members save without ads.";
