import "server-only";

import { randomUUID } from "node:crypto";

import { turnstileMessage, type TurnstileAction } from "./turnstile-shared";

export type { TurnstileAction };

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  Cloudflare Turnstile — the server half (owner, 2026-11-06)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * The browser widget (features/auth/turnstile.tsx) proves the visitor is a person and hands the form a one-time token.
 * A token proves nothing until a server asks Cloudflare about it, which is this file. Showing the widget without this check
 * is decoration.
 *
 * ── Who checks which token ────────────────────────────────────────────────
 *
 *   /api/auth/otp, the sign-up and sign-in code: checked HERE. The code is minted with the service key
 *     (admin.generateLink), which Supabase never captcha-checks, so Supabase's own setting cannot protect it. This route
 *     creates accounts, so it is the one bots want most.
 *   /api/admin/auth/{login,reauth,forgot-password}: checked HERE, with the visitor's own IP. Then the password check
 *     runs on a one-off service-key client (createAuthCheckClient), which Supabase does not captcha-check, so these
 *     routes work the same whether or not captcha is switched on in Supabase.
 *   The member password sign-in on /login goes from the browser straight to Supabase, so SUPABASE checks that token, once
 *     "Bot and Abuse Protection" is on in the Supabase dashboard with the same Turnstile secret.
 *
 * A token is single-use: each one is checked by exactly one of the two, never both.
 *
 * ── Switched by configuration ─────────────────────────────────────────────
 *
 * No TURNSTILE_SECRET_KEY means not enforced: every check passes, exactly as before this file existed. That is what makes
 * the rollout safe (deploy, then set the keys). With the secret set, a missing or rejected token is refused.
 *
 * ── Fails open on Cloudflare being unreachable, never on a bad token ───────
 *
 * Cloudflare saying "no" is a refusal. Cloudflare not answering (timeout, 5xx, its own internal-error) lets the request
 * through, logged, because a sign-in is a critical action (AGENTS.md rule 4) and every one of these routes keeps its own
 * rate limit behind this check. An attacker cannot make our server's call to Cloudflare fail, so this opens nothing they
 * control.
 */

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 4000;
/** Cloudflare's tokens are about 2 KB at most. Anything longer is not one. */
const MAX_TOKEN = 2048;


export type TurnstileVerdict =
  | { ok: true; skipped?: "disabled" | "unreachable" }
  | { ok: false; reason: "missing" | "invalid" | "action" };

export function turnstileEnforced(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!env.TURNSTILE_SECRET_KEY?.trim();
}

/** A real IPv4 or IPv6 address, or undefined. `clientId` answers "anonymous" with no header, which must not be sent. */
function ipOrUndefined(ip: string | null | undefined): string | undefined {
  const v = ip?.trim();
  if (!v) return undefined;
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(v) || /^[0-9a-f:]+$/i.test(v) ? v : undefined;
}

export async function verifyTurnstile(
  token: unknown,
  opts: { action: TurnstileAction; ip?: string | null; env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch },
): Promise<TurnstileVerdict> {
  const env = opts.env ?? process.env;
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return { ok: true, skipped: "disabled" };
  if (typeof token !== "string" || !token.trim() || token.length > MAX_TOKEN) return { ok: false, reason: "missing" };

  const form = new URLSearchParams({ secret, response: token.trim(), idempotency_key: randomUUID() });
  const ip = ipOrUndefined(opts.ip);
  if (ip) form.set("remoteip", ip);

  let body: { success?: boolean; action?: string; "error-codes"?: string[] };
  try {
    const res = await (opts.fetchImpl ?? fetch)(SITEVERIFY, { method: "POST", body: form, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (!res.ok) {
      console.warn("[turnstile] siteverify unreachable, letting it through", { status: res.status, action: opts.action });
      return { ok: true, skipped: "unreachable" };
    }
    body = (await res.json()) as typeof body;
  } catch (e) {
    console.warn("[turnstile] siteverify unreachable, letting it through", { error: String(e).slice(0, 120), action: opts.action });
    return { ok: true, skipped: "unreachable" };
  }

  const codes = Array.isArray(body["error-codes"]) ? body["error-codes"] : [];
  if (body.success !== true) {
    // Cloudflare's own fault, not the visitor's
    if (codes.includes("internal-error")) return { ok: true, skipped: "unreachable" };
    // logs the codes only: never the token, the IP or anything the visitor typed
    console.warn("[turnstile] token refused", { action: opts.action, codes: codes.slice(0, 4) });
    return { ok: false, reason: "invalid" };
  }
  // Cloudflare's test keys answer with an empty action, so only a real, different action refuses
  if (body.action && body.action !== opts.action) {
    console.warn("[turnstile] token from another form", { expected: opts.action, got: String(body.action).slice(0, 32) });
    return { ok: false, reason: "action" };
  }
  return { ok: true };
}

/** The one sentence a refused check produces. Says nothing about the account. */
export const TURNSTILE_REFUSED = turnstileMessage("failed");
