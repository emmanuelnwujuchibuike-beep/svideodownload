import { createVerify } from "node:crypto";

/**
 * Google AdMob rewarded-ad server-side verification (SSV). Google calls our callback with the reward's details and an
 * ECDSA (P-256, SHA-256) signature over the query string up to `&signature=`; the public keys are published at
 * VERIFIER_KEYS_URL. https://developers.google.com/admob/android/ssv
 */
export const VERIFIER_KEYS_URL = "https://www.gstatic.com/admob/reward/verifier-keys.json";

export type VerifierKeys = Map<string, string>; // keyId → PEM

export function parseVerifierKeys(raw: unknown): VerifierKeys {
  const out: VerifierKeys = new Map();
  const keys = (raw as { keys?: { keyId?: number | string; pem?: string }[] } | null)?.keys ?? [];
  for (const k of keys) if (k.keyId !== undefined && typeof k.pem === "string") out.set(String(k.keyId), k.pem);
  return out;
}

export interface SsvParams {
  customData: string;
  userId: string;
  transactionId: string;
  adUnit: string;
}

/** The query string's signed part and its fields, or null when it isn't a signed SSV callback. */
export function verifySsv(rawQuery: string, keys: VerifierKeys): SsvParams | null {
  const q = rawQuery.startsWith("?") ? rawQuery.slice(1) : rawQuery;
  const at = q.indexOf("&signature=");
  if (at <= 0) return null;
  const message = q.slice(0, at);
  const params = new URLSearchParams(q);
  const signature = params.get("signature");
  const keyId = params.get("key_id");
  if (!signature || !keyId) return null;
  const pem = keys.get(keyId);
  if (!pem) return null;
  try {
    const ok = createVerify("sha256").update(message).verify({ key: pem, dsaEncoding: "der" }, Buffer.from(signature, "base64url"));
    if (!ok) return null;
  } catch {
    return null;
  }
  return {
    customData: params.get("custom_data") ?? "",
    userId: params.get("user_id") ?? "",
    transactionId: params.get("transaction_id") ?? "",
    adUnit: params.get("ad_unit") ?? "",
  };
}

let cache: { at: number; keys: VerifierKeys } | null = null;
/** Google's keys, kept for a day (they rotate rarely). */
export async function loadVerifierKeys(fetchImpl: typeof fetch = fetch): Promise<VerifierKeys> {
  if (cache && Date.now() - cache.at < 24 * 3600e3 && cache.keys.size) return cache.keys;
  const res = await fetchImpl(VERIFIER_KEYS_URL, { cache: "no-store" });
  if (!res.ok) throw new Error(`verifier keys ${res.status}`);
  const keys = parseVerifierKeys(await res.json());
  cache = { at: Date.now(), keys };
  return keys;
}
