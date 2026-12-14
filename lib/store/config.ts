/**
 * The digital code store (0351, owner 2026-12-14) — environment only, never `settings`:
 *
 *   STORE_CODE_KEY            base64 of 32 random bytes — encrypts every delivered code (AES-256-GCM). Without it the
 *                             store sells nothing: a code we could not store safely is never bought.
 *
 *   APHROGIFT_API_KEY         Aphro Gift reseller key (Bearer) — created after 2FA + the API Agreement
 *   APHROGIFT_WEBHOOK_SECRET  the webhook signing secret (X-Aphro-Signature: t=…,v1=…)
 *   APHROGIFT_API_BASE        optional override, default https://aphrogift.com/api/v1
 *
 *   DTONE_API_KEY             DT One DVS API key (HTTP Basic user) — from a DT Shop account
 *   DTONE_API_SECRET          DT One DVS API secret (HTTP Basic password)
 *   DTONE_ENV                 "production" for https://dvs-api.dtone.com/v1, anything else = pre-production
 *
 * A supplier is usable only when its keys are present AND an admin switched it on (store_suppliers.enabled).
 */
export type SupplierId = "aphrogift" | "dtone";
export const SUPPLIER_IDS: readonly SupplierId[] = ["aphrogift", "dtone"];
export const isSupplierId = (v: unknown): v is SupplierId => v === "aphrogift" || v === "dtone";

export interface AphroGiftConfig {
  apiKey: string;
  webhookSecret: string;
  apiBase: string;
}
export interface DtOneConfig {
  apiKey: string;
  apiSecret: string;
  apiBase: string;
  mode: "production" | "preprod";
}

type Env = Record<string, string | undefined>;
const httpsBase = (v: string | undefined, fallback: string) => {
  const s = (v ?? "").trim();
  return /^https:\/\/[^\s]+$/.test(s) ? s.replace(/\/+$/, "") : fallback;
};

export function aphroGiftConfig(env: Env = process.env): AphroGiftConfig {
  return { apiKey: (env.APHROGIFT_API_KEY ?? "").trim(), webhookSecret: (env.APHROGIFT_WEBHOOK_SECRET ?? "").trim(), apiBase: httpsBase(env.APHROGIFT_API_BASE, "https://aphrogift.com/api/v1") };
}

export function dtOneConfig(env: Env = process.env): DtOneConfig {
  const production = (env.DTONE_ENV ?? "").trim().toLowerCase() === "production";
  return {
    apiKey: (env.DTONE_API_KEY ?? "").trim(),
    apiSecret: (env.DTONE_API_SECRET ?? "").trim(),
    apiBase: production ? "https://dvs-api.dtone.com/v1" : "https://preprod-dvs-api.dtone.com/v1",
    mode: production ? "production" : "preprod",
  };
}

export function supplierConfigured(id: SupplierId, env: Env = process.env): boolean {
  if (id === "aphrogift") {
    const c = aphroGiftConfig(env);
    return c.apiKey.length >= 16;
  }
  const c = dtOneConfig(env);
  return c.apiKey.length >= 8 && c.apiSecret.length >= 8;
}

/** The 32-byte code key, or null when it is missing or malformed. */
export function storeCodeKey(env: Env = process.env): Buffer | null {
  const raw = (env.STORE_CODE_KEY ?? "").trim();
  if (!raw) return null;
  try {
    const key = Buffer.from(raw, "base64");
    return key.length === 32 ? key : null;
  } catch {
    return null;
  }
}

/** How long the purchase request waits for a supplier before handing the order to the background checks. */
export const SUPPLIER_TIMEOUT_MS = 12_000;
/** An order not resolved after this long is put in front of an admin (the wallet reservation stays). */
export const ORDER_REVIEW_AFTER_MS = 6 * 60 * 60_000;
