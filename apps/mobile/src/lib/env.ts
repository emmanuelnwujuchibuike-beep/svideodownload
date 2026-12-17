/**
 * Public configuration. Every value here is bundled into the app and readable by
 * anyone who has it — only public values belong here (see .env.example).
 *
 * `process.env.EXPO_PUBLIC_*` must be read with the full literal name: Expo
 * inlines those at build time, and a dynamic lookup would come back empty.
 */
export interface PublicEnv {
  apiBaseUrl: string;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  googleEnabled: boolean;
  appleEnabled: boolean;
  /** Cloudflare Stream's public customer code (the website's NEXT_PUBLIC_CF_STREAM_CUSTOMER_CODE), for videos stored only in Stream. */
  streamCustomerCode: string | null;
}

function clean(value: string | undefined): string | null {
  const v = value?.trim();
  return v ? v : null;
}

export const env: PublicEnv = {
  apiBaseUrl: clean(process.env.EXPO_PUBLIC_API_BASE_URL) ?? "https://www.frenzsave.com",
  supabaseUrl: clean(process.env.EXPO_PUBLIC_SUPABASE_URL),
  supabaseAnonKey: clean(process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY),
  googleEnabled: process.env.EXPO_PUBLIC_AUTH_GOOGLE === "1",
  appleEnabled: process.env.EXPO_PUBLIC_AUTH_APPLE === "1",
  streamCustomerCode: clean(process.env.EXPO_PUBLIC_CF_STREAM_CUSTOMER_CODE),
};

/** Names of the variables still missing — shown in the app instead of a silent failure. */
export function missingEnv(e: PublicEnv = env): string[] {
  const missing: string[] = [];
  if (!e.supabaseUrl) missing.push("EXPO_PUBLIC_SUPABASE_URL");
  if (!e.supabaseAnonKey) missing.push("EXPO_PUBLIC_SUPABASE_ANON_KEY");
  return missing;
}
