import { createClient as createSupabaseClient, type SupabaseClient, type User } from "@supabase/supabase-js";

import { bearer } from "@/lib/api/authenticate";
import { createClient as createCookieClient } from "@/lib/supabase/server";

/**
 * The Supabase client for a route that writes under RLS, for EITHER sign-in:
 *
 *   native app (iOS / Android) → `Authorization: Bearer <supabase access token>`
 *   web                       → the session cookie (unchanged)
 *
 * With a valid bearer token the client carries that token on every database
 * request, so Postgres sees the same `auth.uid()` and applies the SAME RLS
 * policies the cookie client does — nothing is widened, unlike switching a
 * route to the service-role client. The token is checked with Supabase Auth
 * first (`getUser(token)`), exactly as `getSessionUser` does.
 *
 * A missing or rejected bearer falls back to the cookie session, so every
 * existing web caller behaves exactly as before.
 */
export interface RequestSupabase {
  supabase: SupabaseClient;
  user: User | null;
  via: "bearer" | "cookie";
}

export function tokenScopedClient(token: string): SupabaseClient {
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    // Server side, per request: never store, refresh or read a session from a URL.
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function getRequestSupabase(request: Request): Promise<RequestSupabase> {
  const token = bearer(request);
  if (token) {
    try {
      const client = tokenScopedClient(token);
      const { data, error } = await client.auth.getUser(token);
      if (!error && data.user) return { supabase: client, user: data.user, via: "bearer" };
    } catch {
      /* fall through to the cookie session */
    }
  }
  const supabase = (await createCookieClient()) as unknown as SupabaseClient;
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return { supabase, user, via: "cookie" };
  } catch {
    return { supabase, user: null, via: "cookie" };
  }
}
