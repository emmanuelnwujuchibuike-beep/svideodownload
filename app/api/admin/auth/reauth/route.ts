import { NextResponse } from "next/server";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { markReauthenticated } from "@/lib/admin/reauth";
import { checkLoginAllowed, noteLoginFailure } from "@/lib/admin/login-throttle";
import { clientId } from "@/lib/rate-limit";
import { TURNSTILE_REFUSED, verifyTurnstile } from "@/lib/security/turnstile";
import { createAuthCheckClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  POST /api/admin/auth/reauth — prove it is still you
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Sensitive operations (payment settings, deleting users, changing admins,
 * balances) require the password again, recently, even though the session is
 * perfectly valid.
 *
 * This is the answer to the one real hole a long-lived session leaves: an
 * unlocked laptop. The session is legitimately valid for weeks — that is the
 * requirement — so the control cannot be a session timeout. It is a fresh proof
 * of knowledge at the moment of the dangerous action.
 *
 * ── 🔴 THE PASSWORD IS VERIFIED, NEVER STORED ─────────────────────────────
 * It is sent once, checked against Supabase, and goes out of scope. Nothing
 * writes it anywhere, and the marker it produces (see lib/admin/reauth.ts) is a
 * signed, short-lived, HttpOnly cookie containing a timestamp and the user id —
 * no credential material at all.
 *
 * ── Why `signInWithPassword` and not a dedicated "verify" call ────────────
 * Supabase has no password-verification endpoint. So the check is a sign-in
 * with the same credentials, done since 2026-11-06 on a one-off client that
 * never touches this request's cookies (see the call below): the admin's own
 * session, and its 2FA level, stay exactly as they were. What it proves is
 * that the person at the keyboard knows the password.
 */
export async function POST(request: Request) {
  // Only an already-authenticated administrator may even attempt this. Without
  // this line the endpoint would be an unauthenticated password oracle.
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;

  let password = "";
  let turnstileToken: unknown;
  try {
    const body = (await request.json()) as { password?: unknown; turnstileToken?: unknown };
    password = typeof body.password === "string" ? body.password : "";
    turnstileToken = body.turnstileToken;
  } catch {
    return NextResponse.json({ error: "Enter your password." }, { status: 400 });
  }

  if (!password) {
    return NextResponse.json({ error: "Enter your password." }, { status: 400 });
  }

  const email = gate.user.email;
  if (!email) {
    return NextResponse.json({ error: "Could not verify." }, { status: 400 });
  }

  // Throttled on the same ledger as the login form: this endpoint takes a
  // password, so it is a guessing target like any other.
  const ip = clientId(request.headers);
  const allowed = await checkLoginAllowed(email, ip);
  if (!allowed.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Try again shortly." },
      { status: 429, headers: { "Retry-After": String(allowed.retryAfterSeconds) } },
    );
  }
  // the bot check (owner, 2026-11-06), after the throttle. Not enforced until TURNSTILE_SECRET_KEY is set.
  const human = await verifyTurnstile(turnstileToken, { action: "admin_reauth", ip });
  if (!human.ok) {
    return NextResponse.json({ error: TURNSTILE_REFUSED, code: "turnstile" }, { status: 403 });
  }

  if (allowed.delayMs > 0) await new Promise((r) => setTimeout(r, allowed.delayMs));

  /*
    Checked on a one-off service-key client (createAuthCheckClient), so it works whether or not captcha is on in
    Supabase, and the admin's own session is left exactly as it is: before 2026-11-06 a re-auth replaced it with a new
    password-only session, which also dropped a 2FA-verified (aal2) session back to aal1. The session this check
    creates is revoked straight away, so none are left behind.
  */
  const check = createAuthCheckClient();
  const { error } = await check.auth.signInWithPassword({ email, password });
  if (!error) await check.auth.signOut({ scope: "local" }).catch(() => undefined);

  if (error) {
    await noteLoginFailure(email, ip);
    // Generic, and identical to the login form's wording.
    return NextResponse.json({ error: "Incorrect password." }, { status: 401 });
  }

  await markReauthenticated(gate.user.id);

  return NextResponse.json({ ok: true });
}
