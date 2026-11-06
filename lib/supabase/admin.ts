import "server-only";

import { createClient } from "@supabase/supabase-js";

/**
 * Service-role Supabase client. BYPASSES Row Level Security — only ever import
 * this from trusted server code (cron jobs, admin route handlers, webhooks).
 * Never expose the service role key to the browser.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");

  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/**
 * A ONE-OFF service-key client for an auth call our own route has already bot-checked (owner, 2026-11-06): the admin
 * password sign-in, the admin re-auth and the admin password reset. Those routes verify the Cloudflare Turnstile token
 * themselves, against the visitor's real IP (lib/security/turnstile.ts). Supabase does not captcha-check a call made
 * with the service key, so these routes keep working whether or not "Bot and Abuse Protection" is on in Supabase, and
 * the token is checked exactly once.
 *
 * 🔴 Never reuse one: after `signInWithPassword` it holds that member's session, and every later call on it would run
 * as them. Make one, use it for the one call, drop it.
 */
export function createAuthCheckClient() {
  return createAdminClient();
}
