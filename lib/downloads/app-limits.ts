import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { DEFAULT_APP_LIMITS, sanitizeAppLimits, type AppLimitSettings } from "./app-limits-config";

export * from "./app-limits-config";

/** settings.app_limits — the app's own save limits and reward ad (admin → App saves & ads). */
const KEY = "app_limits";
const hasSupabase = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

let cache: { at: number; value: AppLimitSettings } | null = null;

/** The admin's settings, cached for a minute. Fails to the defaults (5 a month, reward ad on) — never to "unlimited". */
export async function getAppLimits(): Promise<AppLimitSettings> {
  if (cache && Date.now() - cache.at < 60_000) return cache.value;
  if (!hasSupabase) return DEFAULT_APP_LIMITS;
  try {
    const { data } = await createAdminClient().from("settings").select("value").eq("key", KEY).maybeSingle();
    const value = sanitizeAppLimits(data?.value ?? {});
    cache = { at: Date.now(), value };
    return value;
  } catch {
    return DEFAULT_APP_LIMITS;
  }
}

export async function setAppLimits(input: unknown): Promise<AppLimitSettings> {
  const value = sanitizeAppLimits(input);
  const { error } = await createAdminClient().from("settings").upsert({ key: KEY, value }, { onConflict: "key" });
  if (error) throw new Error(error.message);
  cache = { at: Date.now(), value };
  return value;
}
