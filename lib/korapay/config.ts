/**
 * Korapay configuration (owner 2026-12-11: Korapay is the payment rail for members in Africa). Secrets live only in the
 * environment (Vercel / .env.local), never in `settings`:
 *
 *   KORAPAY_SECRET_KEY   sk_live_… / sk_test_… — server calls AND the webhook signature (Korapay signs with it)
 *   KORAPAY_API_BASE     optional, default https://api.korapay.com/merchant/api/v1
 *   KORAPAY_DCC          optional, "off" stops asking Korapay to convert the dollar price into the member's currency
 *
 * Korapay is usable when the secret key is set — nothing else is needed to open a checkout.
 */
export interface KorapayConfig {
  secretKey: string;
  apiBase: string;
  /** Dynamic Currency Conversion: price in USD, the member pays in their own currency (on unless KORAPAY_DCC=off). */
  dcc: boolean;
  mode: "test" | "live" | "unknown";
}

export const KORAPAY_DEFAULT_BASE = "https://api.korapay.com/merchant/api/v1";

export function resolveKorapayConfig(env: Record<string, string | undefined> = process.env): KorapayConfig {
  const secretKey = (env.KORAPAY_SECRET_KEY ?? "").trim();
  const base = (env.KORAPAY_API_BASE ?? "").trim();
  return {
    secretKey,
    apiBase: /^https:\/\/[^\s]+$/.test(base) ? base.replace(/\/+$/, "") : KORAPAY_DEFAULT_BASE,
    dcc: (env.KORAPAY_DCC ?? "").trim().toLowerCase() !== "off",
    mode: secretKey.startsWith("sk_live_") ? "live" : secretKey.startsWith("sk_test_") ? "test" : "unknown",
  };
}

export function getKorapayConfig(): KorapayConfig {
  return resolveKorapayConfig(process.env);
}

export function korapayEnabled(cfg: KorapayConfig = getKorapayConfig()): boolean {
  return cfg.secretKey.length >= 16;
}
