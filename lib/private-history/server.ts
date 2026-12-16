import "server-only";

import { createHmac, randomBytes, randomInt, scrypt as scryptCb, type ScryptOptions } from "node:crypto";
import { cookies } from "next/headers";

import { pinPepper } from "@/lib/coin/pin";
import { getPlanLimits, getUserPlan } from "@/lib/monetization/plan";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { headPrivate } from "@/lib/storage/r2";
import { vaultKey } from "@/lib/vault/vault";

/**
 * PRIVATE HISTORY (owner 2026-12-15, migration 0354) — the server side of the History PIN and the unlock session.
 *
 * WHAT PROTECTS A PRIVATE ITEM
 *   - its `downloads` row is invisible to every browser read (RLS 0354) — only these server routes, scoped to the
 *     verified member, read it, and only with a live unlock session do they hand out its link, picture or file;
 *   - its file lives in the PRIVATE R2 bucket (never public), encrypted at rest by the storage provider, and is only
 *     ever handed out as a short presigned link, after the unlock session is checked;
 *   - the device copy and the cached picture are deleted when the item is made private.
 *   The file is NOT encrypted with a key derived from the PIN. That is deliberate: Forgot PIN can then reset by email
 *   without losing anything. We never claim otherwise.
 *
 * THE PIN: 4-6 digits, scrypt(HMAC-SHA256(server pepper, "frenz-history-pin:" + user + ":" + pin), salt) — the same
 * construction and pepper as the Frenz Coin PIN (lib/coin/pin.ts) under a different label, so the two never match.
 * Counted attempts and growing lockouts live in the database (0354), not here.
 *
 * THE SESSION: a random token in an httpOnly, SameSite=Strict cookie; the database keeps only HMAC(pepper, token). It
 * slides by the member's inactivity timeout (1-60 min) on every use and ends on Lock, sign-out or a PIN reset.
 */

const KEYLEN = 32;
const SCRYPT = { N: 1 << 15, r: 8, p: 1 } as const;
const COOKIE = "fz_private";
/** The cookie itself never outlives the longest timeout; the database decides the real end (sliding). */
const COOKIE_MAX_AGE = 60 * 60;

/** The limits the database applies (attempts before a lockout, lockout minutes, reset code life and rate). */
export const PRIVATE_PIN_POLICY = { maxAttempts: 5, lockMinutes: 15, resetTtlMinutes: 10, resetMaxPerHour: 3, resetCodeMaxAttempts: 5 } as const;

export const TIMEOUT_CHOICES = [1, 5, 15, 30, 60] as const;

type Params = { algorithm: "scrypt"; N: number; r: number; p: number; keylen: number; pepper: string };

/** 4 to 6 digits, not one digit repeated and not a straight run. The server decides; the browser only helps. */
export function privatePinProblem(pin: unknown): "format" | "too_simple" | null {
  if (typeof pin !== "string" || !/^[0-9]{4,6}$/.test(pin)) return "format";
  if (/^(\d)\1+$/.test(pin)) return "too_simple";
  const d = [...pin].map(Number);
  const steps = d.slice(1).map((x, i) => (x - d[i]! + 10) % 10);
  if (steps.every((s) => s === 1) || steps.every((s) => s === 9)) return "too_simple";
  return null;
}

export function pinErrorText(p: "format" | "too_simple"): string {
  return p === "format" ? "Your PIN is 4 to 6 digits." : "Choose a PIN that isn't one digit repeated or a straight run.";
}

function scrypt(password: Buffer, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => scryptCb(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))));
}

export async function deriveHistoryPinKey(pin: string, salt: Buffer, userId: string, p: Pick<Params, "N" | "r" | "p" | "keylen">, pepper: string): Promise<Buffer> {
  const peppered = createHmac("sha256", pepper).update(`frenz-history-pin:${userId}:${pin}`).digest();
  return scrypt(peppered, salt, p.keylen, { N: p.N, r: p.r, p: p.p, maxmem: 128 * p.N * p.r * 2 });
}

async function hashNew(pin: string, userId: string, pepper: string) {
  const salt = randomBytes(16);
  const params: Params = { algorithm: "scrypt", ...SCRYPT, keylen: KEYLEN, pepper: "v1" };
  return { hash: await deriveHistoryPinKey(pin, salt, userId, params, pepper), salt, params };
}

const hex = (b: Buffer) => `\\x${b.toString("hex")}`;
const tokenHash = (userId: string, token: string, pepper: string) => createHmac("sha256", pepper).update(`frenz-history-private-session:${userId}:${token}`).digest();
export const resetCodeHash = (code: string, userId: string, pepper: string) => createHmac("sha256", pepper).update(`frenz-history-pin-reset:${userId}:${code}`).digest();

/** The verified member's id from their Supabase session, or null. Never taken from the request. */
export async function memberId(): Promise<string | null> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user?.id ?? null;
  } catch {
    return null;
  }
}

export async function memberEmail(): Promise<{ id: string; email: string | null } | null> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    return { id: user.id, email: user.email_confirmed_at && user.email && user.email.includes("@") ? user.email : null };
  } catch {
    return null;
  }
}

// ── the cookie ────────────────────────────────────────────────────────────────

async function readCookie(): Promise<{ session: string; token: string } | null> {
  const raw = (await cookies()).get(COOKIE)?.value ?? "";
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/.exec(raw);
  return m ? { session: m[1]!, token: m[2]! } : null;
}

async function writeCookie(session: string, token: string) {
  (await cookies()).set(COOKIE, `${session}.${token}`, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: COOKIE_MAX_AGE });
}

export async function clearPrivateCookie() {
  (await cookies()).delete(COOKIE);
}

// ── status and session ────────────────────────────────────────────────────────

export type PinStatus = { set: boolean; lockedUntil: string | null; timeoutMinutes: number };

/** null = can't be read (database down, migration not run): callers fail closed. */
export async function privatePinStatus(userId: string): Promise<PinStatus | null> {
  const { data, error } = await createAdminClient().rpc("history_pin_status", { p_user: userId });
  if (error) return null;
  const r = (data ?? {}) as { set?: boolean; locked_until?: string | null; timeout_minutes?: number };
  return { set: !!r.set, lockedUntil: r.locked_until ?? null, timeoutMinutes: Number(r.timeout_minutes) || 5 };
}

/** Is this browser unlocked for this member right now? Slides the session forward when it is. Any doubt = locked. */
export async function privateUnlocked(userId: string): Promise<boolean> {
  const pepper = pinPepper();
  const c = await readCookie();
  if (!pepper || !c) return false;
  const { data, error } = await createAdminClient().rpc("private_history_session", { p_user: userId, p_session: c.session, p_token_hash: hex(tokenHash(userId, c.token, pepper)) });
  if (error) return false;
  return !!(data as { ok?: boolean } | null)?.ok;
}

export type PinOutcome = { ok: true } | { ok: false; status: number; error: string; reason?: string; retryAfter?: string | null; left?: number };

const UNAVAILABLE: PinOutcome = { ok: false, status: 503, error: "Private History isn't available right now. Try again shortly." };

function refused(reason: string, retryAfter?: string | null, left?: number): PinOutcome {
  if (reason === "locked") return { ok: false, status: 429, reason, retryAfter: retryAfter ?? null, error: "Too many wrong PINs. Private History is locked for a while — try later, or use Forgot PIN." };
  if (reason === "no_pin") return { ok: false, status: 409, reason, error: "Create your Private PIN first." };
  return { ok: false, status: 401, reason: "failed", left, error: left === undefined ? "That PIN isn't right." : left > 0 ? `That PIN isn't right. ${left} ${left === 1 ? "try" : "tries"} left.` : "That PIN isn't right." };
}

/** Create the PIN (once). */
export async function setPrivatePin(userId: string, pin: unknown, confirm: unknown): Promise<PinOutcome> {
  const pepper = pinPepper();
  if (!pepper) return UNAVAILABLE;
  const p = privatePinProblem(pin);
  if (p) return { ok: false, status: 400, error: pinErrorText(p) };
  if (pin !== confirm) return { ok: false, status: 400, error: "The two PINs don't match." };
  const h = await hashNew(pin as string, userId, pepper);
  const { data, error } = await createAdminClient().rpc("set_history_pin", { p_user: userId, p_hash: hex(h.hash), p_salt: hex(h.salt), p_params: h.params });
  if (error) return UNAVAILABLE;
  const r = (data ?? {}) as { ok?: boolean; reason?: string };
  if (r.ok) return { ok: true };
  if (r.reason === "exists") return { ok: false, status: 409, error: "You already have a Private PIN." };
  return { ok: false, status: 400, error: "That PIN couldn't be saved." };
}

async function begin(userId: string, purpose: "unlock" | "change", pin: string, pepper: string): Promise<{ attemptId: string; key: Buffer; left: number } | PinOutcome> {
  const { data, error } = await createAdminClient().rpc("begin_history_pin_attempt", { p_user: userId, p_purpose: purpose, p_policy: PRIVATE_PIN_POLICY });
  if (error) return UNAVAILABLE;
  const r = (data ?? {}) as { ok?: boolean; reason?: string; retry_after?: string; attempt_id?: string; salt?: string; params?: Partial<Params>; left?: number };
  if (!r.ok || !r.attempt_id || !r.salt || !r.params) return refused(r.reason ?? "failed", r.retry_after);
  const p = r.params;
  if (p.algorithm !== "scrypt" || !Number.isSafeInteger(p.N) || !Number.isSafeInteger(p.r) || !Number.isSafeInteger(p.p) || !Number.isSafeInteger(p.keylen)) return UNAVAILABLE;
  const key = await deriveHistoryPinKey(pin, Buffer.from(r.salt, "hex"), userId, { N: p.N!, r: p.r!, p: p.p!, keylen: p.keylen! }, pepper);
  return { attemptId: r.attempt_id, key, left: Number(r.left ?? 0) };
}

/** A correct PIN opens an unlock session for THIS browser (the cookie). */
export async function unlockPrivate(userId: string, pin: unknown): Promise<PinOutcome & { timeoutMinutes?: number }> {
  const pepper = pinPepper();
  if (!pepper) return UNAVAILABLE;
  if (typeof pin !== "string" || !/^[0-9]{4,6}$/.test(pin)) return { ok: false, status: 400, error: "Your PIN is 4 to 6 digits." };
  const b = await begin(userId, "unlock", pin, pepper);
  if (!("attemptId" in b)) return b;
  const token = randomBytes(32).toString("base64url");
  const { data, error } = await createAdminClient().rpc("unlock_private_history", {
    p_user: userId,
    p_attempt: b.attemptId,
    p_derived: hex(b.key),
    p_token_hash: hex(tokenHash(userId, token, pepper)),
    p_policy: PRIVATE_PIN_POLICY,
  });
  if (error) return UNAVAILABLE;
  const r = (data ?? {}) as { ok?: boolean; reason?: string; session_id?: string; timeout_minutes?: number };
  if (!r.ok || !r.session_id) return refused(r.reason ?? "failed", null, r.reason === "failed" ? b.left : undefined);
  await writeCookie(r.session_id, token);
  return { ok: true, timeoutMinutes: Number(r.timeout_minutes) || 5 };
}

/** Lock: this browser's session (or every session of the member), and the cookie goes. Never fails the caller. */
export async function lockPrivate(userId: string | null, everywhere = false): Promise<void> {
  const c = await readCookie();
  if (userId) await createAdminClient().rpc("lock_private_history", { p_user: userId, p_session: everywhere ? null : (c?.session ?? null) }).then(() => undefined, () => undefined);
  // signed out already (the sign-out beacon can land after the auth cookie went): end this browser's session by its id
  else if (c) await createAdminClient().rpc("revoke_private_history_session", { p_session: c.session }).then(() => undefined, () => undefined);
  await clearPrivateCookie();
}

export async function changePrivatePin(userId: string, current: unknown, next: unknown, confirm: unknown): Promise<PinOutcome> {
  const pepper = pinPepper();
  if (!pepper) return UNAVAILABLE;
  if (typeof current !== "string" || !/^[0-9]{4,6}$/.test(current)) return { ok: false, status: 400, error: "Enter your current PIN." };
  const p = privatePinProblem(next);
  if (p) return { ok: false, status: 400, error: pinErrorText(p) };
  if (next !== confirm) return { ok: false, status: 400, error: "The two new PINs don't match." };
  const b = await begin(userId, "change", current, pepper);
  if (!("attemptId" in b)) return b;
  const h = await hashNew(next as string, userId, pepper);
  const { data, error } = await createAdminClient().rpc("change_history_pin", {
    p_user: userId,
    p_attempt: b.attemptId,
    p_current: hex(b.key),
    p_hash: hex(h.hash),
    p_salt: hex(h.salt),
    p_params: h.params,
    p_policy: PRIVATE_PIN_POLICY,
  });
  if (error) return UNAVAILABLE;
  const r = (data ?? {}) as { ok?: boolean; reason?: string };
  return r.ok ? { ok: true } : refused(r.reason ?? "failed", null, b.left);
}

/** Forgot PIN, step 1: an 8-digit code by email to the CONFIRMED address. The caller sends the email. */
export async function requestPrivatePinReset(userId: string, send: (code: string, minutes: number) => Promise<boolean>): Promise<boolean> {
  const pepper = pinPepper();
  if (!pepper) return false;
  const code = String(randomInt(0, 100_000_000)).padStart(8, "0");
  const { data, error } = await createAdminClient().rpc("request_history_pin_reset", { p_user: userId, p_code_hash: hex(resetCodeHash(code, userId, pepper)), p_policy: PRIVATE_PIN_POLICY });
  if (error) return false;
  const r = (data ?? {}) as { issued?: boolean; expires_minutes?: number };
  if (r.issued) await send(code, Number(r.expires_minutes) || 10);
  return true;
}

/** Forgot PIN, step 2: the code + a new PIN. Ends every unlock session. Nothing private is lost (see the top). */
export async function completePrivatePinReset(userId: string, code: unknown, next: unknown, confirm: unknown): Promise<PinOutcome> {
  const pepper = pinPepper();
  if (!pepper) return UNAVAILABLE;
  if (typeof code !== "string" || !/^[0-9]{8}$/.test(code)) return { ok: false, status: 400, error: "Enter the 8-digit code from the email." };
  const p = privatePinProblem(next);
  if (p) return { ok: false, status: 400, error: pinErrorText(p) };
  if (next !== confirm) return { ok: false, status: 400, error: "The two PINs don't match." };
  const h = await hashNew(next as string, userId, pepper);
  const { data, error } = await createAdminClient().rpc("complete_history_pin_reset", {
    p_user: userId,
    p_code_hash: hex(resetCodeHash(code, userId, pepper)),
    p_hash: hex(h.hash),
    p_salt: hex(h.salt),
    p_params: h.params,
    p_policy: PRIVATE_PIN_POLICY,
  });
  if (error) return UNAVAILABLE;
  return (data as { ok?: boolean } | null)?.ok ? { ok: true } : { ok: false, status: 400, error: "That code isn't right or has expired. Ask for a new one." };
}

export async function setPrivateTimeout(userId: string, minutes: unknown): Promise<boolean> {
  if (typeof minutes !== "number" || !(TIMEOUT_CHOICES as readonly number[]).includes(minutes)) return false;
  const { data, error } = await createAdminClient().rpc("set_history_private_timeout", { p_user: userId, p_minutes: minutes });
  return !error && !!(data as { ok?: boolean } | null)?.ok;
}

// ── private rows ──────────────────────────────────────────────────────────────

/** The `downloads.format` packing (features/history/sync.ts): formatId ~|~ kind ~|~ quality ~|~ size ~|~ status ~|~ reason. */
export const SEP = "~|~";

export type PrivateRow = { id: string; source_url: string; platform: string; title: string | null; thumbnail: string | null; format: string | null; created_at: string; private_since: string | null };

export function unpackFormat(format: string | null): { formatId: string; kind: string; qualityLabel: string; size: number | null } {
  const [formatId = "best", kind = "video", qualityLabel = "", sizeStr = ""] = String(format ?? "").split(SEP);
  return { formatId, kind, qualityLabel, size: sizeStr ? Number(sizeStr) || null : null };
}

/** Every private row of a member (service role, scoped to the verified id). */
export async function privateRows(userId: string): Promise<PrivateRow[] | null> {
  const out: PrivateRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await createAdminClient()
      .from("downloads")
      .select("id, source_url, platform, title, thumbnail, format, created_at, private_since")
      .eq("user_id", userId)
      .eq("is_private", true)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + 999);
    // 42703 = the is_private column isn't there yet (0354 still applying): then nothing CAN be private — not an error
    if (error) return error.code === "42703" ? out : null;
    if (!data) return out;
    out.push(...(data as PrivateRow[]));
    if (data.length < 1000) return out;
  }
}

export type PrivateStorage = { used: number; limit: number | null };

/**
 * How much Private holds for this member, and their plan's cap (Free 1 GB, owner 2026-12-15; Pro/Business none —
 * lib/monetization/plan.ts privateStorageBytes, which the admin plan_limits override can change). null = can't tell:
 * callers that would ADD to Private fail closed.
 */
export async function privateStorage(userId: string): Promise<PrivateStorage | null> {
  const [plan, limits] = await Promise.all([getUserPlan(userId), getPlanLimits()]);
  const limit = limits[plan]?.privateStorageBytes ?? null;
  let used = 0;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await createAdminClient()
      .from("downloads")
      .select("id, private_bytes")
      .eq("user_id", userId)
      .eq("is_private", true)
      .order("id", { ascending: true })
      .range(from, from + 999);
    // 42703 = 0356 (private_bytes) isn't applied yet: measure the kept files themselves — slower, the same answer
    if (error?.code === "42703") return { used: await keptBytes(userId), limit };
    if (error) return null;
    const rows = (data ?? []) as { private_bytes: number | string | null }[];
    for (const r of rows) used += Number(r.private_bytes) || 0;
    if (rows.length < 1000) break;
  }
  return { used, limit };
}

/** The bytes a member's private items keep in the vault, read from storage itself (one HEAD per private download). */
async function keptBytes(userId: string): Promise<number> {
  const keys = await privateVaultKeys(userId);
  if (!keys) return 0;
  let total = 0;
  for (const k of keys) total += (await headPrivate(k))?.size ?? 0;
  return total;
}

export function formatBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(n >= 10 * 1024 ** 3 ? 0 : 1).replace(/\.0$/, "")} GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`;
  return `${Math.max(0, Math.round(n / 1024))} KB`;
}

/** The vault keys of a member's private items: Clear history and the vault's own Remove leave these alone. */
export async function privateVaultKeys(userId: string): Promise<Set<string> | null> {
  const rows = await privateRows(userId);
  if (!rows) return null;
  return new Set(rows.map((r) => {
    const f = unpackFormat(r.format);
    return vaultKey(userId, r.source_url, f.formatId, f.kind);
  }));
}
