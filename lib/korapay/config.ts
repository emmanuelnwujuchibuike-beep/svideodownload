/**
 * Korapay configuration (owner 2026-12-11: Korapay is the payment rail for members in Africa). Secrets live only in the
 * environment (Vercel / .env.local), never in `settings`:
 *
 *   KORAPAY_SECRET_KEY   sk_live_… / sk_test_… — server calls AND the webhook signature (Korapay signs with it)
 *   KORAPAY_API_BASE     optional, default https://api.korapay.com/merchant/api/v1
 *   KORAPAY_DCC          optional, "off" stops asking Korapay to convert the dollar price into the member's currency
 *   KORAPAY_LOCAL_CURRENCIES optional, comma list (default NGN,GHS,KES,ZAR,EGP,TZS). Owner 2026-12-11 "charge in local
 *                        currency": a member is charged in their own country's currency when it is in this list (Korapay
 *                        must have that currency's collections switched on), otherwise in naira. Remove one here if Korapay
 *                        refuses it, until they enable it.
 *   KORAPAY_CURRENCY     optional, "NGN" (default) or "USD" — what a checkout is charged in. Owner 2026-12-11: NGN while
 *                        Korapay has USD collections / DCC switched off on the account ("Conversion from NGN to USD is
 *                        not enabled"); the dollar price is converted at the live rate. Set "USD" once Korapay enables it.
 *
 * Korapay is usable when the secret key is set — nothing else is needed to open a checkout.
 */
export interface KorapayConfig {
  secretKey: string;
  apiBase: string;
  /** Dynamic Currency Conversion: price in USD, the member pays in their own currency (on unless KORAPAY_DCC=off). */
  dcc: boolean;
  /** What checkouts are charged in: NGN (the dollar price converted here) or USD (Korapay converts, DCC). */
  currency: "NGN" | "USD";
  /** The local currencies a member may be charged in (KORAPAY_LOCAL_CURRENCIES); naira for everyone else. */
  localCurrencies: ReadonlySet<string>;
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
    currency: (env.KORAPAY_CURRENCY ?? "").trim().toUpperCase() === "USD" ? "USD" : "NGN",
    localCurrencies: parseLocalCurrencies(env.KORAPAY_LOCAL_CURRENCIES),
    mode: secretKey.startsWith("sk_live_") ? "live" : secretKey.startsWith("sk_test_") ? "test" : "unknown",
  };
}

/** Two-decimal currencies Korapay collects in — the only ones a charge can be pinned and matched exactly in. */
export const KORAPAY_CHARGEABLE: ReadonlySet<string> = new Set(["NGN", "GHS", "KES", "ZAR", "EGP", "TZS"]);

function parseLocalCurrencies(raw: string | undefined): ReadonlySet<string> {
  if (raw === undefined || !raw.trim()) return KORAPAY_CHARGEABLE;
  const out = new Set(raw.split(",").map((c) => c.trim().toUpperCase()).filter((c) => KORAPAY_CHARGEABLE.has(c)));
  out.add("NGN");
  return out;
}

export function getKorapayConfig(): KorapayConfig {
  return resolveKorapayConfig(process.env);
}

export function korapayEnabled(cfg: KorapayConfig = getKorapayConfig()): boolean {
  return cfg.secretKey.length >= 16;
}
