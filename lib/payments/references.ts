import { randomUUID } from "node:crypto";

/**
 * Merchant references for Flutterwave checkouts (Part 2). One prefix per purpose,
 * each with `_fw_` so a reference names its provider by itself — a webhook, a return
 * page or a reconcile can never send a Flutterwave reference down the Paystack path or
 * the other way round. Paystack's references are unchanged (`frenz_cr_topup_…`,
 * `frenz_sub_…`, `frenz_vf_…`, `frenz_ad_…`).
 *
 * Flutterwave requires `tx_ref` to be unique per transaction; these are a prefix plus a
 * random UUID (hex, no dashes for SUB/verification, matching their existing shapes), at
 * most 54 characters, letters/digits/underscore/dash only.
 */
export const FLUTTERWAVE_REFERENCE_PREFIX = {
  wallet_topup: "frenz_cr_topup_fw_",
  sub_purchase: "frenz_sub_fw_",
  verification: "frenz_vf_fw_",
  ad_campaign: "frenz_ad_fw_",
  // 2026-10-23: an AI plan's FIRST charge on a Flutterwave payment plan (lib/ai/credits/plan-attempts.ts)
  ai_subscription: "frenz_ai_plan_fw_",
  // 2026-10-23: a Pro / Business site plan's FIRST charge on a Flutterwave payment plan
  site_subscription: "frenz_site_fw_",
  // Frenz Coin Part 4 (0280): a Frenz Coin deposit — settled only by lib/coin/deposits.ts, never as an AI-credit top-up
  coin_deposit: "frenz_coin_dep_fw_",
} as const;

export type FlutterwaveReferencePurpose = keyof typeof FLUTTERWAVE_REFERENCE_PREFIX;

export function newFlutterwaveReference(purpose: FlutterwaveReferencePurpose): string {
  const id = randomUUID();
  return `${FLUTTERWAVE_REFERENCE_PREFIX[purpose]}${purpose === "sub_purchase" || purpose === "verification" ? id.replace(/-/g, "") : id}`;
}

const SHAPES: Record<FlutterwaveReferencePurpose, RegExp> = {
  wallet_topup: /^frenz_cr_topup_fw_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  sub_purchase: /^frenz_sub_fw_[0-9a-f]{32}$/,
  verification: /^frenz_vf_fw_[0-9a-f]{32}$/,
  ad_campaign: /^frenz_ad_fw_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  ai_subscription: /^frenz_ai_plan_fw_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  site_subscription: /^frenz_site_fw_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  coin_deposit: /^frenz_coin_dep_fw_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
};

/** Which purpose a Flutterwave reference we minted is for — null for anything else (a Paystack reference, a forgery). */
export function flutterwaveReferencePurpose(reference: unknown): FlutterwaveReferencePurpose | null {
  if (typeof reference !== "string") return null;
  for (const p of Object.keys(SHAPES) as FlutterwaveReferencePurpose[]) if (SHAPES[p].test(reference)) return p;
  return null;
}

export const isFlutterwaveReference = (reference: unknown): reference is string => flutterwaveReferencePurpose(reference) !== null;

/*
 * ═══════════════════════════════════════════════════════════════════════════
 *  KORAPAY (2026-12-11) — the rail for members in Africa
 * ═══════════════════════════════════════════════════════════════════════════
 * The same purposes and shapes as Flutterwave's, with `_kp_` instead of `_fw_`, so a Korapay reference can never be sent
 * down the Flutterwave or Paystack path (or the other way round). SUB and verification carry a dashless UUID (their
 * guards' shape, as Flutterwave's), the rest a dashed one.
 */
export const KORAPAY_REFERENCE_PREFIX = {
  wallet_topup: "frenz_cr_topup_kp_",
  sub_purchase: "frenz_sub_kp_",
  verification: "frenz_vf_kp_",
  ad_campaign: "frenz_ad_kp_",
  ai_subscription: "frenz_ai_plan_kp_",
  site_subscription: "frenz_site_kp_",
  coin_deposit: "frenz_coin_dep_kp_",
} as const satisfies Record<FlutterwaveReferencePurpose, string>;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const dashless = (p: FlutterwaveReferencePurpose) => p === "sub_purchase" || p === "verification";

/**
 * 🔴 Korapay refuses a reference longer than 50 characters (2026-12-11: every coin deposit, wallet top-up and AI plan
 * failed — `frenz_coin_dep_kp_` + a dashed uuid is 54 — while the 50-character site-plan reference opened). Every new
 * Korapay reference is therefore the prefix + 32 hex (no dashes): at most 50. Dashed ones already recorded still parse.
 */
export const KORAPAY_REFERENCE_MAX = 50;

export function newKorapayReference(purpose: FlutterwaveReferencePurpose): string {
  return `${KORAPAY_REFERENCE_PREFIX[purpose]}${randomUUID().replace(/-/g, "")}`;
}

/** Which purpose a Korapay reference we minted is for — null for anything else. */
export function korapayReferencePurpose(reference: unknown): FlutterwaveReferencePurpose | null {
  if (typeof reference !== "string") return null;
  for (const p of Object.keys(KORAPAY_REFERENCE_PREFIX) as FlutterwaveReferencePurpose[]) if (new RegExp(`^${KORAPAY_REFERENCE_PREFIX[p]}(?:[0-9a-f]{32}${dashless(p) ? "" : `|${UUID}`})$`).test(reference)) return p;
  return null;
}

export const isKorapayReference = (reference: unknown): reference is string => korapayReferencePurpose(reference) !== null;

/*
 * ─────────────────────────────────────────────────────────────────────────────
 *  BACHS (2026-12-11) — the rail for members in Africa (naira in Nigeria, dollars elsewhere); Korapay keeps payouts
 * ─────────────────────────────────────────────────────────────────────────────
 * The same purposes, with `_bx_` and 32 hex: every reference is at most 50 characters.
 */
export const BACHS_REFERENCE_PREFIX = {
  wallet_topup: "frenz_cr_topup_bx_",
  sub_purchase: "frenz_sub_bx_",
  verification: "frenz_vf_bx_",
  ad_campaign: "frenz_ad_bx_",
  ai_subscription: "frenz_ai_plan_bx_",
  site_subscription: "frenz_site_bx_",
  coin_deposit: "frenz_coin_dep_bx_",
} as const satisfies Record<FlutterwaveReferencePurpose, string>;

export function newBachsReference(purpose: FlutterwaveReferencePurpose): string {
  return `${BACHS_REFERENCE_PREFIX[purpose]}${randomUUID().replace(/-/g, "")}`;
}

/** Which purpose a Bachs reference we minted is for — null for anything else. */
export function bachsReferencePurpose(reference: unknown): FlutterwaveReferencePurpose | null {
  if (typeof reference !== "string") return null;
  for (const p of Object.keys(BACHS_REFERENCE_PREFIX) as FlutterwaveReferencePurpose[]) if (new RegExp(`^${BACHS_REFERENCE_PREFIX[p]}[0-9a-f]{32}$`).test(reference)) return p;
  return null;
}

export const isBachsReference = (reference: unknown): reference is string => bachsReferencePurpose(reference) !== null;

/** A hosted-checkout rail (we mint the reference and settle from our own attempt row): Flutterwave, Korapay or Bachs. */
export type HostedRail = "flutterwave" | "korapay" | "bachs";

/** The rail AND purpose of one of our hosted-checkout references, or null (a Paystack reference, a forgery). */
export function hostedReference(reference: unknown): { rail: HostedRail; purpose: FlutterwaveReferencePurpose } | null {
  const fw = flutterwaveReferencePurpose(reference);
  if (fw) return { rail: "flutterwave", purpose: fw };
  const kp = korapayReferencePurpose(reference);
  if (kp) return { rail: "korapay", purpose: kp };
  const bx = bachsReferencePurpose(reference);
  return bx ? { rail: "bachs", purpose: bx } : null;
}

/** The purpose of a Flutterwave OR Korapay reference — where both settle through the same attempt-row path. */
export function hostedReferencePurpose(reference: unknown): FlutterwaveReferencePurpose | null {
  return hostedReference(reference)?.purpose ?? null;
}
