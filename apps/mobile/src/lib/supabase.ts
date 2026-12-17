/**
 * The app's Supabase client — the SAME Supabase project as the website, with the
 * public anon key only. The session lives in the Keychain/Keystore
 * (secure-storage.ts), refreshes itself while the app is in the foreground, and
 * pauses refreshing in the background.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AppState, Platform } from "react-native";

import { env } from "./env";
import { secureStore } from "./secure-storage";

let client: SupabaseClient | null = null;
let appStateHooked = false;

/** Null until EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY are set. */
export function getSupabase(): SupabaseClient | null {
  if (client) return client;
  if (!env.supabaseUrl || !env.supabaseAnonKey) return null;

  client = createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      storage: secureStore(),
      storageKey: "frenz.auth",
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false, // native has no URL to read a session from
      flowType: "pkce", // OAuth returns a code that is exchanged in-app (auth/oauth.ts)
    },
  });

  if (!appStateHooked && Platform.OS !== "web") {
    appStateHooked = true;
    AppState.addEventListener("change", (state) => {
      if (state === "active") void client?.auth.startAutoRefresh();
      else void client?.auth.stopAutoRefresh();
    });
  }
  return client;
}

/** The current access token, or null when signed out / not configured. Never logged. */
export async function getAccessToken(): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.access_token ?? null;
}
