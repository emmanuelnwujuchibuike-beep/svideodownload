import { limitRegion } from "@/lib/geo/limit-region";

import { REGION_COPY } from "./region-copy";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  WHERE A MEMBER PAYS FROM — Africa (Korapay) or the rest of the world (crypto)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner 2026-12-11: every paid button opens a region page first. The member picks "Africa" or "Rest of the world"
 * MANUALLY ("we shouldn't only rely on region … users should also choose manually"), and the server checks the pick:
 *
 *   · "africa"  → Korapay, but only when the member really is in Africa. The location is the DEVICE's own time zone
 *                 first and the IP's country only without one (lib/geo/limit-region.ts) — a VPN changes the IP, never
 *                 the phone's clock zone, so a VPN cannot open Korapay from outside Africa, and cannot shut it for a
 *                 member who is in Africa. A pick from outside Africa is BLOCKED (owner: "block it").
 *   · "world"   → crypto only, through the Frenz Coin wallet (a crypto deposit, then "Pay from wallet"). Open to
 *                 everyone, Africa included. No card checkout exists for it.
 *
 * Paystack and Flutterwave take no new payments (owner: "turn off paystack … turn off flutterwave too").
 */
export type PaymentRegion = "africa" | "world";

/** The 54 African states plus the African territories Cloudflare reports (EH Western Sahara, RE Réunion, YT Mayotte, SH St Helena, IO). */
export const AFRICA_COUNTRIES: ReadonlySet<string> = new Set([
  "DZ", "AO", "BJ", "BW", "BF", "BI", "CV", "CM", "CF", "TD", "KM", "CG", "CD", "CI", "DJ", "EG", "GQ", "ER", "SZ", "ET",
  "GA", "GM", "GH", "GN", "GW", "KE", "LS", "LR", "LY", "MG", "MW", "ML", "MR", "MU", "MA", "MZ", "NA", "NE", "NG", "RW",
  "ST", "SN", "SC", "SL", "SO", "ZA", "SS", "SD", "TZ", "TG", "TN", "UG", "ZM", "ZW",
  "EH", "RE", "YT", "SH", "IO",
]);

export function isAfricanCountry(country: string | null | undefined): boolean {
  return AFRICA_COUNTRIES.has((country ?? "").trim().toUpperCase());
}

export function parsePaymentRegion(v: unknown): PaymentRegion | null {
  return v === "africa" || v === "world" ? v : null;
}

export type RegionCode = "REGION_REQUIRED" | "REGION_BLOCKED" | "CRYPTO_ONLY";
export type AfricaCheckout = { ok: true; country: string } | { ok: false; status: number; code: RegionCode; error: string };

export { REGION_COPY };

/**
 * May this request open a Korapay checkout? `region` is the member's manual pick (from the body); the location is the
 * server's own reading (device zone first, then IP) — the body never says where the member is.
 */
export function africaCheckout(headers: Headers, region: unknown): AfricaCheckout {
  const pick = parsePaymentRegion(region);
  if (!pick) return { ok: false, status: 400, code: "REGION_REQUIRED", error: REGION_COPY.required };
  if (pick === "world") return { ok: false, status: 409, code: "CRYPTO_ONLY", error: REGION_COPY.cryptoOnly };
  const where = limitRegion(headers);
  if (!isAfricanCountry(where.country)) {
    console.warn("[payments] africa pick refused", { source: where.source, country: where.country || "unknown", ip: where.ipCountry || "unknown", vpnSuspected: where.vpnSuspected });
    return { ok: false, status: 403, code: "REGION_BLOCKED", error: REGION_COPY.blocked };
  }
  return { ok: true, country: where.country };
}
