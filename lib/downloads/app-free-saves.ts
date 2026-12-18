import "server-only";

import { createHash, createHmac } from "node:crypto";

import { getUserPlan } from "@/lib/monetization/plan";
import { createAdminClient } from "@/lib/supabase/admin";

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
 */
export const APP_FREE_SAVES = 5;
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

export const isPaidPlan = (plan: string) => plan === "pro" || plan === "business";

export interface AppSaveAllowance {
  pro: boolean;
  freeLimit: number;
  /** free saves used by this account or this phone (0 for Pro) */
  freeUsed: number;
}

/** For the app's screen only (GET /api/v1/app/config). Fails open to "unknown" = 0 used; the save route decides. */
export async function appSaveAllowance(userId: string, deviceHash: string | null): Promise<AppSaveAllowance> {
  const plan = await getUserPlan(userId);
  if (isPaidPlan(plan)) return { pro: true, freeLimit: APP_FREE_SAVES, freeUsed: 0 };
  const db = createAdminClient();
  let q = db.from("app_free_saves").select("id", { count: "exact", head: true });
  q = deviceHash ? q.or(`user_id.eq.${userId},device_hash.eq.${deviceHash}`) : q.eq("user_id", userId);
  const { count } = await q;
  return { pro: false, freeLimit: APP_FREE_SAVES, freeUsed: Math.min(APP_FREE_SAVES, count ?? 0) };
}

export type FreeSaveVerdict = { ok: true; pro: boolean } | { ok: false; reason: "used_up" | "unavailable" };

/**
 * The save route's gate. Pro: yes. Free: one of the free saves is taken (idempotent per link + format), or no.
 * Fails CLOSED for a free member: if the count can't be checked, the save is refused rather than given away.
 */
export async function claimAppSave(userId: string, deviceHash: string | null, subject: string): Promise<FreeSaveVerdict> {
  const plan = await getUserPlan(userId);
  if (isPaidPlan(plan)) return { ok: true, pro: true };
  const { data, error } = await createAdminClient().rpc("claim_app_free_save", { p_user: userId, p_device: deviceHash, p_subject: subject, p_limit: APP_FREE_SAVES });
  if (error) return { ok: false, reason: "unavailable" };
  const r = (data ?? {}) as { ok?: boolean; reason?: string };
  if (r.ok) return { ok: true, pro: false };
  return { ok: false, reason: r.reason === "used_up" ? "used_up" : "unavailable" };
}

export const FREE_SAVES_USED_UP = `You've used your ${APP_FREE_SAVES} free saves. Saving in the app is for Pro members.`;
