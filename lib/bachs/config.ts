/**
 * Bachs (bachs.io) — the card / bank-transfer rail for members in Africa (owner 2026-12-11: "replace kora with bachs …
 * naira for nigeria users alone … bachs usd checkout for users outside nigeria"). Korapay keeps the payouts.
 *
 * Secrets live only in the environment (Vercel / .env.local), never in `settings`:
 *
 *   BACHS_SECRET_KEY      sk_live_… / sk_sandbox_… — the prefix picks the host
 *   BACHS_WEBHOOK_SECRET  the webhook endpoint's signing secret (developer portal)
 *   BACHS_API_BASE        optional override of the host
 *
 * Bachs is usable only with BOTH: a payment we could not verify is never taken.
 */
export interface BachsConfig {
  secretKey: string;
  webhookSecret: string;
  apiBase: string;
  mode: "live" | "sandbox" | "unknown";
}

export function resolveBachsConfig(env: Record<string, string | undefined> = process.env): BachsConfig {
  const secretKey = (env.BACHS_SECRET_KEY ?? "").trim();
  const base = (env.BACHS_API_BASE ?? "").trim();
  return {
    secretKey,
    webhookSecret: (env.BACHS_WEBHOOK_SECRET ?? "").trim(),
    apiBase: /^https:\/\/[^\s]+$/.test(base) ? base.replace(/\/+$/, "") : secretKey.startsWith("sk_live_") ? "https://api.bachs.io" : "https://sandbox-api.bachs.io",
    mode: secretKey.startsWith("sk_live_") ? "live" : secretKey.startsWith("sk_sandbox_") ? "sandbox" : "unknown",
  };
}

export function getBachsConfig(): BachsConfig {
  return resolveBachsConfig(process.env);
}

export function bachsEnabled(cfg: BachsConfig = getBachsConfig()): boolean {
  return cfg.secretKey.length >= 16 && cfg.webhookSecret.length >= 8;
}
