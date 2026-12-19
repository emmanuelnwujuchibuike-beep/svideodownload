import { describe, expect, it } from "vitest";

import {
  APPLE_BUNDLE_ID,
  COIN_CATEGORIES,
  PRODUCT_KINDS,
  categoryOfPurpose,
  coinCategoryLabel,
  coinEntryFacts,
  eligibleMethods,
  isFrenzAppleProductId,
  marketplaceKind,
  methodAllowed,
  productKind,
  type PayContext,
  type ProductKindRule,
} from "./payments";

const coinPack = { productId: `${APPLE_BUNDLE_ID}.coins.500`, kind: "coin_pack" as const, enabled: true };
const proPlan = { productId: `${APPLE_BUNDLE_ID}.ai.pro.monthly`, kind: "ai_plan" as const, enabled: true };
const web: PayContext = { platform: "web", region: "africa", coinReady: true, bachsReady: true, providerReady: true };
const android: PayContext = { ...web, platform: "android" };
const ios = (over: Partial<PayContext> = {}): PayContext => ({ ...web, platform: "ios", appleReady: true, appleProducts: [coinPack, proPlan], ...over });

describe("the two systems never mix", () => {
  it("Exclusive Sub is never paid in Frenz Coin, anywhere", () => {
    for (const ctx of [web, android, ios()]) expect(eligibleMethods("exclusive_sub", ctx).methods).not.toContain("frenz_coin");
  });

  it("Exclusive Sub is bought on the website through BACHs only", () => {
    expect(eligibleMethods("exclusive_sub", web).methods).toEqual(["bachs"]);
    expect(eligibleMethods("exclusive_sub", android).methods).toEqual([]);
    expect(eligibleMethods("exclusive_sub", ios()).methods).toEqual([]);
    expect(eligibleMethods("exclusive_sub", ios()).note).toMatch(/website/);
  });

  it("no Frenz Coin product belongs to Exclusive, and Exclusive has no coin category", () => {
    const ex = productKind("exclusive_sub");
    expect(ex.system).toBe("exclusive_sub");
    expect(ex.category).toBeNull();
    for (const p of PRODUCT_KINDS.filter((k) => k.system === "frenz_coin" && k.kind !== "coin_pack")) expect(p.category, p.kind).not.toBeNull();
  });
});

describe("iPhone", () => {
  it("coins are bought with Apple only, and only with a configured pack", () => {
    expect(eligibleMethods("coin_pack", ios()).methods).toEqual(["apple_iap"]);
    expect(eligibleMethods("coin_pack", ios({ appleProducts: [] })).methods).toEqual([]);
    expect(eligibleMethods("coin_pack", ios({ appleReady: false })).methods).toEqual([]);
    expect(eligibleMethods("coin_pack", ios({ appleProducts: [{ ...coinPack, enabled: false }] })).methods).toEqual([]);
    expect(eligibleMethods("coin_pack", ios({ appleProducts: [{ ...coinPack, productId: "com.other.coins" }] })).methods).toEqual([]);
  });

  it("never offers a card, BACHs or the website for anything", () => {
    for (const p of PRODUCT_KINDS) {
      const m = eligibleMethods(p.kind, ios()).methods;
      expect(m, p.kind).not.toContain("bachs");
      expect(m, p.kind).not.toContain("other_provider");
      expect(m, p.kind).not.toContain("website_checkout");
    }
  });

  it("in-app products are paid in coins only while coins are on sale through Apple", () => {
    expect(eligibleMethods("ai_credits", ios()).methods).toEqual(["frenz_coin"]);
    expect(eligibleMethods("ad_campaign", ios()).methods).toEqual(["frenz_coin"]);
    expect(eligibleMethods("ai_credits", ios({ appleProducts: [proPlan] })).methods).toEqual([]);
  });

  it("Q1: every in-app product draws Apple-bought coins only", () => {
    for (const p of PRODUCT_KINDS.filter((k) => k.use === "in_app" && k.ios.includes("frenz_coin"))) expect(p.iosCoins, p.kind).toBe("apple_only");
  });

  it("creator gifts wait for Apple-funded Gift Coin", () => {
    expect(eligibleMethods("creator_gift", ios()).methods).toEqual([]);
    expect(eligibleMethods("creator_gift", web).methods).toEqual(["frenz_coin"]);
  });

  it("Marketplace: digital gift cards with Apple coins (Q4), top-ups with any coins, unclassified items not at all", () => {
    expect(eligibleMethods("digital_voucher", ios()).methods).toEqual(["frenz_coin"]);
    expect(eligibleMethods("digital_voucher", ios({ appleProducts: [] })).methods).toEqual([]);
    expect(eligibleMethods("telecom_topup", ios({ appleProducts: [] })).methods).toEqual(["frenz_coin"]);
    expect(productKind("telecom_topup").appleCoinsMayPay).toBe(false);
    expect(eligibleMethods("marketplace_item", ios()).methods).toEqual([]);
    expect(eligibleMethods("marketplace_item", web).methods).toEqual(["frenz_coin"]);
  });

  it("AI plans: an Apple subscription or one period in coins", () => {
    expect(eligibleMethods("ai_plan", ios()).methods).toEqual(["apple_iap", "frenz_coin"]);
    expect(eligibleMethods("ai_plan", ios({ appleProducts: [coinPack] })).methods).toEqual(["frenz_coin"]);
  });
});

describe("web and Android", () => {
  it("never offer Apple", () => {
    for (const p of PRODUCT_KINDS) {
      expect(eligibleMethods(p.kind, web).methods).not.toContain("apple_iap");
      expect(eligibleMethods(p.kind, android).methods).not.toContain("apple_iap");
    }
  });

  it("coins are bought through BACHs and the other providers", () => {
    expect(eligibleMethods("coin_pack", web).methods).toEqual(["bachs", "other_provider"]);
  });

  it("drop what isn't switched on, and the rest of the world skips BACHs", () => {
    expect(eligibleMethods("ai_credits", { platform: "web" }).methods).toEqual([]);
    expect(eligibleMethods("ai_credits", { ...web, region: "rest", providerReady: false }).methods).toEqual(["frenz_coin"]);
  });

  it("methodAllowed agrees with the list (the server's check)", () => {
    expect(methodAllowed("exclusive_sub", "frenz_coin", web)).toBe(false);
    expect(methodAllowed("coin_pack", "apple_iap", web)).toBe(false);
    expect(methodAllowed("coin_pack", "apple_iap", ios())).toBe(true);
  });
});

describe("categories", () => {
  it("are exactly the owner's five, in order", () => {
    expect(COIN_CATEGORIES.map((c) => c.label)).toEqual(["AI Services", "Subscriptions", "Ad Campaign", "Marketplace", "Other Services"]);
  });

  it("Ad Campaign is its own category, never Marketplace", () => {
    expect(productKind("ad_campaign").category).toBe("ad_campaign");
    expect(categoryOfPurpose("ad_campaign")).toBe("ad_campaign");
    expect(coinCategoryLabel("ad_campaign")).toBe("Ad Campaign");
    expect(categoryOfPurpose("store")).toBe("marketplace");
    expect(categoryOfPurpose("topup")).toBe("marketplace");
  });

  it("maps every purpose the ledger writes, and anything new to Other Services", () => {
    expect(categoryOfPurpose("ai_credits")).toBe("ai_services");
    expect(categoryOfPurpose("ai_plan")).toBe("subscriptions");
    expect(categoryOfPurpose("verification")).toBe("subscriptions");
    expect(categoryOfPurpose("something_new")).toBe("other_services");
    expect(categoryOfPurpose(null)).toBe("other_services");
  });

  it("marketplace items are not all alike, and anything unclassified is held for review", () => {
    expect(marketplaceKind("digital_voucher")).toBe("digital_voucher");
    expect(marketplaceKind("telecom")).toBe("telecom_topup");
    expect(marketplaceKind("review")).toBe("marketplace_item");
    expect(marketplaceKind("physical")).toBe("marketplace_item");
    expect(marketplaceKind(undefined)).toBe("marketplace_item");
    for (const k of ["digital_voucher", "telecom_topup", "marketplace_item"] as const) expect(productKind(k).category).toBe("marketplace");
  });
});

describe("the table itself", () => {
  const check = (rows: readonly ProductKindRule[]) => {
    const problems: string[] = [];
    for (const p of rows) {
      if (p.web.includes("apple_iap") || p.android.includes("apple_iap")) problems.push(`${p.kind}: Apple outside iPhone`);
      if (p.ios.some((m) => m === "bachs" || m === "other_provider" || m === "website_checkout")) problems.push(`${p.kind}: an outside payment on iPhone`);
      if (p.system === "exclusive_sub" && [...p.web, ...p.android, ...p.ios].includes("frenz_coin")) problems.push(`${p.kind}: Exclusive in coins`);
      if (p.appleCoinsMayPay !== (p.iosCoins === "apple_only")) problems.push(`${p.kind}: Apple coins and the iPhone coin rule disagree`);
      if ((p.iosCoins !== null) !== p.ios.includes("frenz_coin")) problems.push(`${p.kind}: iPhone coin rule without coins`);
      if (p.use === "outside_app" && p.appleCoinsMayPay && p.kind !== "digital_voucher") problems.push(`${p.kind}: Apple coins outside the app`);
      if (p.ios.includes("apple_iap") && !p.appleType) problems.push(`${p.kind}: Apple without a type`);
      if (p.why.length < 20) problems.push(`${p.kind}: no reason`);
    }
    return problems;
  };

  it("holds every rule", () => {
    expect(check(PRODUCT_KINDS)).toEqual([]);
    expect(new Set(PRODUCT_KINDS.map((p) => p.kind)).size).toBe(PRODUCT_KINDS.length);
  });

  it("has teeth: a bad row is caught", () => {
    const bad = PRODUCT_KINDS.map((p) => (p.kind === "exclusive_sub" ? { ...p, web: ["bachs", "frenz_coin"] as const } : p.kind === "telecom_topup" ? { ...p, appleCoinsMayPay: true, iosCoins: "apple_only" as const } : p));
    expect(check(bad)).toHaveLength(2);
  });

  it("Apple product ids must be ours", () => {
    expect(isFrenzAppleProductId(`${APPLE_BUNDLE_ID}.coins.100`)).toBe(true);
    expect(isFrenzAppleProductId("com.evil.coins")).toBe(false);
    expect(isFrenzAppleProductId(`${APPLE_BUNDLE_ID}.x y`)).toBe(false);
  });
});

describe("coin history facts", () => {
  it("purchases carry their category; refunds of a purchase too", () => {
    expect(coinEntryFacts("purchase", { purpose: "ad_campaign" })).toEqual({ category: "ad_campaign", funding: "frenz_coin", restricted: null });
    expect(coinEntryFacts("purchase", { purpose: "store" }).category).toBe("marketplace");
    expect(coinEntryFacts("refund", { purpose: "store" }).category).toBe("marketplace");
    expect(coinEntryFacts("deposit", { provider: "bachs" }).category).toBeNull();
  });

  it("names the funding source, and marks Apple and promotional coins as restricted", () => {
    expect(coinEntryFacts("deposit", { provider: "bachs" })).toMatchObject({ funding: "bachs", restricted: null });
    expect(coinEntryFacts("deposit", { provider: "korapay", channel: "bank_transfer" }).funding).toBe("bank_transfer");
    expect(coinEntryFacts("deposit", { source: "apple_iap" })).toMatchObject({ funding: "apple_iap", restricted: "apple" });
    expect(coinEntryFacts("purchase", { purpose: "ai_credits", funding: "apple_iap" })).toMatchObject({ category: "ai_services", funding: "apple_iap", restricted: "apple" });
    expect(coinEntryFacts("bonus", { source: "promo" })).toMatchObject({ restricted: "promo" });
    expect(coinEntryFacts("deposit", { provider: "evil" }).funding).toBeNull();
  });
});
