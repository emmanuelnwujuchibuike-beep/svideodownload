/**
 * Frenz Financial Ecosystem 2.0 — what can be bought, how it may be paid for, and how it is categorised (2026-12-19).
 *
 * ONE table for the website, the server and both apps. The server enforces it (lib/payments/eligibility.ts and, for
 * the money itself, migration 0362); the apps and the website use it to decide which buttons exist, so a payment
 * method that isn't allowed is never shown (Apple 3.1.1 also forbids buttons that steer away from in-app purchase).
 *
 * TWO SEPARATE FINANCIAL SYSTEMS — never merged, never converted into each other:
 *
 *   FRENZ COIN  the central currency. Funded by Apple in-app purchase on iPhone (coin packs), and by BACHs and the
 *               other providers on the website and Android. Spent on AI Services, Subscriptions, Ad Campaign,
 *               Marketplace, Other Services. Web-funded coins keep the existing withdrawal; Apple-funded coins are never
 *               withdrawn, sent or converted (0362, in the database).
 *   EXCLUSIVE SUB  creator subscriptions. Bought ONLY on the website through BACHs, with its own records, earnings and
 *               withdrawals (sub_purchases, sub_balances, sub_ledger). Never paid in Frenz Coin (0362 refuses it).
 *
 * Apple-bought coins are a restricted part of the coin balance: they pay for things used INSIDE Frenz, never for
 * Marketplace goods used outside it, and they are never sent or converted. They are spent last.
 *
 * Dependency-free (part of @frenzsave/sdk). lib/sdk/payments.test.ts pins every row and fails on a bad one.
 */

export type PayPlatform = "web" | "ios" | "android";

/**
 * How something is paid.
 *   apple_iap         StoreKit in the iPhone app
 *   frenz_coin        spent from the Frenz Coin balance
 *   bachs             the BACHs hosted checkout
 *   other_provider    another approved provider through lib/payments/router.ts (Korapay, Paystack, Flutterwave, crypto)
 *   website_checkout  not paid in the app at all: bought on the website (Exclusive Sub)
 */
export type PayMethod = "apple_iap" | "frenz_coin" | "bachs" | "other_provider" | "website_checkout";

export const PAY_METHODS: readonly PayMethod[] = ["apple_iap", "frenz_coin", "bachs", "other_provider", "website_checkout"];

/** The five wallet categories, exactly as the owner named them. Every coin transaction has one. */
export type CoinCategory = "ai_services" | "subscriptions" | "ad_campaign" | "marketplace" | "other_services";

export const COIN_CATEGORIES: readonly { id: CoinCategory; label: string }[] = [
  { id: "ai_services", label: "AI Services" },
  { id: "subscriptions", label: "Subscriptions" },
  { id: "ad_campaign", label: "Ad Campaign" },
  { id: "marketplace", label: "Marketplace" },
  { id: "other_services", label: "Other Services" },
];

export function coinCategoryLabel(id: CoinCategory): string {
  return COIN_CATEGORIES.find((c) => c.id === id)?.label ?? "Other Services";
}

/** What a product is, for the rules. */
export type ProductKind =
  | "coin_pack"
  | "ai_credits"
  | "ai_plan"
  | "frenz_pro"
  | "paid_verification"
  | "ad_campaign"
  | "creator_gift"
  | "marketplace_item"
  | "other_service"
  | "exclusive_sub";

export interface ProductKindRule {
  kind: ProductKind;
  label: string;
  /** the Frenz Coin category it is spent under; null = not a coin spend (funding, or Exclusive) */
  category: CoinCategory | null;
  /** the financial system it belongs to */
  system: "frenz_coin" | "exclusive_sub";
  /** used inside Frenz (Apple's "digital content or features") or outside it (a gift card for another service) */
  use: "in_app" | "outside_app" | "funding";
  web: readonly PayMethod[];
  android: readonly PayMethod[];
  ios: readonly PayMethod[];
  /** Apple-bought coins may pay for it */
  appleCoinsMayPay: boolean;
  /** the App Store type of its Apple product, when one may exist */
  appleType: "consumable" | "subscription" | null;
  /** the rule behind the iPhone row, for App Review and the docs */
  why: string;
}

export const PRODUCT_KINDS: readonly ProductKindRule[] = [
  {
    kind: "coin_pack", label: "Get Frenz Coin", category: null, system: "frenz_coin", use: "funding",
    web: ["bachs", "other_provider"], android: ["bachs", "other_provider"], ios: ["apple_iap"],
    appleCoinsMayPay: false, appleType: "consumable",
    why: "3.1.1: in-app currency is sold with in-app purchase on iPhone. Apple-funded coins are never withdrawn, sent or cashed out (0362).",
  },
  {
    kind: "ai_credits", label: "AI credits and generation", category: "ai_services", system: "frenz_coin", use: "in_app",
    web: ["frenz_coin", "bachs", "other_provider"], android: ["frenz_coin", "bachs", "other_provider"], ios: ["frenz_coin"],
    appleCoinsMayPay: true, appleType: null,
    why: "Paid in Frenz Coin, which iPhone sells through in-app purchase (3.1.1). Coins bought elsewhere may be used too, as coins are also sold in the app (3.1.3(b)).",
  },
  {
    kind: "ai_plan", label: "AI Pro / AI Max", category: "subscriptions", system: "frenz_coin", use: "in_app",
    web: ["frenz_coin", "bachs", "other_provider"], android: ["frenz_coin", "bachs", "other_provider"], ios: ["apple_iap", "frenz_coin"],
    appleCoinsMayPay: true, appleType: "subscription",
    why: "3.1.2: an auto-renewing plan is an Apple subscription on iPhone; one period paid in Frenz Coin is a coin purchase.",
  },
  {
    kind: "frenz_pro", label: "FrenzSave Pro / Business", category: "subscriptions", system: "frenz_coin", use: "in_app",
    web: ["frenz_coin", "bachs", "other_provider"], android: ["frenz_coin", "bachs", "other_provider"], ios: ["frenz_coin"],
    appleCoinsMayPay: true, appleType: null,
    why: "Premium features in the app, paid in Frenz Coin on iPhone (3.1.1).",
  },
  {
    kind: "paid_verification", label: "Blue tick", category: "subscriptions", system: "frenz_coin", use: "in_app",
    web: ["frenz_coin", "bachs", "other_provider"], android: ["frenz_coin", "bachs", "other_provider"], ios: ["frenz_coin"],
    appleCoinsMayPay: true, appleType: null,
    why: "A feature shown in the app, paid in Frenz Coin on iPhone (3.1.1).",
  },
  {
    kind: "ad_campaign", label: "Ad Campaign", category: "ad_campaign", system: "frenz_coin", use: "in_app",
    web: ["frenz_coin", "bachs", "other_provider"], android: ["frenz_coin", "bachs", "other_provider"], ios: ["frenz_coin"],
    appleCoinsMayPay: true, appleType: null,
    why: "Frenz campaigns are placements inside Frenz (in-app promotion), so on iPhone they are paid in Frenz Coin bought through in-app purchase, never by card.",
  },
  {
    kind: "creator_gift", label: "Gifts to creators", category: "other_services", system: "frenz_coin", use: "in_app",
    web: ["frenz_coin"], android: ["frenz_coin"], ios: ["frenz_coin"],
    appleCoinsMayPay: true, appleType: null,
    why: "3.1.1: digital gifts to creators use in-app purchase. They are paid in Frenz Coin, which iPhone sells through in-app purchase.",
  },
  {
    kind: "marketplace_item", label: "Marketplace (gift cards, airtime, codes for other services)", category: "marketplace", system: "frenz_coin", use: "outside_app",
    web: ["frenz_coin"], android: ["frenz_coin"], ios: ["frenz_coin"],
    appleCoinsMayPay: false, appleType: null,
    why: "3.1.3(e) and 3.1.5(a): goods used outside the app are not sold with in-app purchase, so Apple-bought coins never pay for them (0362 refuses it). Coins bought on the website may.",
  },
  {
    kind: "other_service", label: "Other Frenz services", category: "other_services", system: "frenz_coin", use: "in_app",
    web: ["frenz_coin", "bachs", "other_provider"], android: ["frenz_coin", "bachs", "other_provider"], ios: ["frenz_coin"],
    appleCoinsMayPay: true, appleType: null,
    why: "A new Frenz service used in the app: paid in Frenz Coin on iPhone (3.1.1). A new service used outside the app belongs under Marketplace instead.",
  },
  {
    kind: "exclusive_sub", label: "Exclusive Sub", category: null, system: "exclusive_sub", use: "in_app",
    web: ["bachs"], android: [], ios: [],
    appleCoinsMayPay: false, appleType: null,
    why: "Owner's rule: Exclusive Sub is its own system, bought on the website through BACHs only, never with Frenz Coin. Not sold in the apps (on iPhone, 3.1.1 also forbids pointing to the website to buy).",
  },
];

export function productKind(kind: ProductKind): ProductKindRule {
  const r = PRODUCT_KINDS.find((p) => p.kind === kind);
  if (!r) throw new Error(`unknown product kind ${kind}`);
  return r;
}

/**
 * Marketplace items are NOT all alike: an item used inside Frenz (a Frenz code) is an in-app product, one used outside
 * (a gift card for another service) is a Marketplace good. The store says which; anything unknown is treated as
 * outside the app, the stricter rule for Apple coins.
 */
export function marketplaceKind(itemUse: "in_app" | "outside_app" | null | undefined): ProductKind {
  return itemUse === "in_app" ? "other_service" : "marketplace_item";
}

/** App Store products are configured by the admin (product id → coins or plan), never hard-coded here. */
export const APPLE_BUNDLE_ID = "com.frenzsave.app";

export interface AppleProductConfig {
  productId: string;
  kind: "coin_pack" | "ai_plan";
  /** coin_pack: the Frenz Coin (in US cents) the pack adds */
  coinCents?: number;
  /** ai_plan: the plan the subscription gives */
  plan?: "ai_pro" | "ai_max";
  enabled: boolean;
}

/** A product id Frenz could own: our bundle id, then letters, digits, dots, dashes and underscores. */
export function isFrenzAppleProductId(id: unknown): id is string {
  return typeof id === "string" && id.length <= 120 && id.startsWith(`${APPLE_BUNDLE_ID}.`) && /^[A-Za-z0-9._-]+$/.test(id);
}

/** What the caller knows is switched on. Anything missing counts as off. */
export interface PayContext {
  platform: PayPlatform;
  /** the Frenz Coin wallet can pay (switched on, not frozen) */
  coinReady?: boolean;
  /** the BACHs checkout is configured */
  bachsReady?: boolean;
  /** another provider can take this purpose (the router's answer) */
  providerReady?: boolean;
  /** the payment-region pick: "rest" pays through the wallet only (2026-12-11) */
  region?: "africa" | "rest" | null;
  /** Apple in-app purchase is switched on server-side */
  appleReady?: boolean;
  /** the enabled Apple products (from the server), for an apple_iap method of this kind */
  appleProducts?: readonly Pick<AppleProductConfig, "productId" | "kind" | "enabled">[];
}

export interface Eligibility {
  /** the methods to show, in order; empty = not for sale here */
  methods: PayMethod[];
  /** why nothing is offered, for a calm notice. Never a link to another way to pay. */
  note: string | null;
}

function ready(m: PayMethod, kind: ProductKind, ctx: PayContext): boolean {
  switch (m) {
    case "apple_iap":
      return ctx.platform === "ios" && !!ctx.appleReady && (ctx.appleProducts ?? []).some((p) => p.enabled && p.kind === kind && isFrenzAppleProductId(p.productId));
    case "frenz_coin":
      return !!ctx.coinReady;
    case "bachs":
      return !!ctx.bachsReady && ctx.region !== "rest";
    case "other_provider":
      return !!ctx.providerReady;
    case "website_checkout":
      return ctx.platform === "web";
  }
}

/** The one rule: which payment methods to show (and accept) for this product, here. */
export function eligibleMethods(kind: ProductKind, ctx: PayContext): Eligibility {
  const rule = productKind(kind);
  const listed = ctx.platform === "ios" ? rule.ios : ctx.platform === "android" ? rule.android : rule.web;
  // on iPhone, spending coins on an in-app product is fine only while coins are on sale there through Apple (3.1.3(b))
  const coinsSoldHere = ctx.platform !== "ios" || ready("apple_iap", "coin_pack", ctx);
  const methods = listed.filter((m) => ready(m, kind, ctx) && (m !== "frenz_coin" || rule.use === "outside_app" || coinsSoldHere));
  if (methods.length) return { methods, note: null };
  if (!listed.length) return { methods: [], note: rule.system === "exclusive_sub" ? "Exclusive Sub is bought on the Frenz website." : "Not available in this app." };
  return { methods: [], note: "Not available right now." };
}

/** Is this method allowed for this product here? The server's check before any money moves. */
export function methodAllowed(kind: ProductKind, method: PayMethod, ctx: PayContext): boolean {
  return eligibleMethods(kind, ctx).methods.includes(method);
}

/* ── the coin ledger, categorised ──────────────────────────────────────────── */

/** What kind of movement a coin row is, for the history. */
export type CoinTxType = "deposit" | "purchase" | "refund" | "transfer_in" | "transfer_out" | "gift_sent" | "gift_received" | "conversion" | "withdrawal" | "adjustment" | "reversal";

/** Where the money of a coin row came from (funding) or went (spending). */
export type CoinSource = "apple_iap" | "bachs" | "korapay" | "paystack" | "flutterwave" | "crypto" | "bank_transfer" | "frenz_coin" | "admin" | "member";

/** The ledger's purposes (coin_purchases.purpose, the metadata `purpose`) → the owner's five categories. */
export function categoryOfPurpose(purpose: string | null | undefined): CoinCategory {
  switch (purpose) {
    case "ai_credits":
    case "ai_generation":
      return "ai_services";
    case "ai_plan":
    case "site_plan":
    case "plan":
    case "verification":
      return "subscriptions";
    case "ad_campaign":
    case "ads":
    case "boost":
      return "ad_campaign";
    case "store":
    case "topup":
    case "marketplace":
      return "marketplace";
    default:
      return "other_services";
  }
}
