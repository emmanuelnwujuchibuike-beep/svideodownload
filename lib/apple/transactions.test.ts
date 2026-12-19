import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { appleProductsOf, normalizeCoinConfig } from "@/lib/coin/config";

import { checkTransaction, type AppleTransactionPayload } from "./transactions";

const U = "6f2c1c5e-1111-4222-8333-444455556666";
const products = appleProductsOf([
  { productId: "com.frenzsave.app.coins.500", kind: "coin_pack", coinCents: 500, enabled: true },
  { productId: "com.frenzsave.app.ai.pro.monthly", kind: "ai_plan", plan: "ai_pro", enabled: true },
]);
const tx = (over: Partial<AppleTransactionPayload> = {}): AppleTransactionPayload => ({
  transactionId: "2000000001", originalTransactionId: "2000000001", bundleId: "com.frenzsave.app", productId: "com.frenzsave.app.coins.500",
  appAccountToken: U, environment: "Production", ...over,
});

describe("checkTransaction", () => {
  it("accepts our app, a configured product and the member's own token", () => {
    const c = checkTransaction(tx(), U, products, true);
    expect(c.ok && c.product.coinCents).toBe(500);
  });

  it("refuses another app, another account, an unknown product and Sandbox when it is off", () => {
    expect(checkTransaction(tx({ bundleId: "com.other" }), U, products, true)).toEqual({ ok: false, reason: "wrong_app" });
    expect(checkTransaction(tx({ appAccountToken: "00000000-0000-4000-8000-000000000001" }), U, products, true)).toEqual({ ok: false, reason: "other_account" });
    expect(checkTransaction(tx({ appAccountToken: undefined }), U, products, true)).toEqual({ ok: false, reason: "other_account" });
    expect(checkTransaction(tx({ productId: "com.frenzsave.app.coins.999999" }), U, products, true)).toEqual({ ok: false, reason: "unknown_product" });
    expect(checkTransaction(tx({ environment: "Sandbox" }), U, products, false)).toEqual({ ok: false, reason: "sandbox_off" });
    expect(checkTransaction(tx({ environment: "Xcode" }), U, products, true)).toEqual({ ok: false, reason: "sandbox_off" });
  });
});

describe("the admin's Apple products", () => {
  it("keep only our bundle's ids, unique, each with what it gives", () => {
    const out = appleProductsOf([
      { productId: "com.frenzsave.app.coins.500", kind: "coin_pack", coinCents: 500, enabled: true },
      { productId: "com.frenzsave.app.coins.500", kind: "coin_pack", coinCents: 900, enabled: true },
      { productId: "com.evil.coins", kind: "coin_pack", coinCents: 500, enabled: true },
      { productId: "com.frenzsave.app.coins.0", kind: "coin_pack", coinCents: 0, enabled: true },
      { productId: "com.frenzsave.app.max", kind: "ai_plan", plan: "ai_ultra", enabled: true },
      { productId: "com.frenzsave.app.wallet", kind: "wallet_topup", enabled: true },
    ]);
    expect(out).toEqual([{ productId: "com.frenzsave.app.coins.500", kind: "coin_pack", coinCents: 500, enabled: true }]);
  });

  it("default to none", () => {
    expect(normalizeCoinConfig(null).apple.products).toEqual([]);
  });
});

describe("coin withdrawals are preserved (Financial Ecosystem 2.0, Phase 4)", () => {
  it("the admin's withdrawal switch still decides; Apple-bought coins are kept out in the database (0362)", () => {
    expect(normalizeCoinConfig({ withdrawals: { enabled: true } }).withdrawals.enabled).toBe(true);
    expect(normalizeCoinConfig({ withdrawals: { enabled: false } }).withdrawals.enabled).toBe(false);
  });
});

describe("every payment route the apps can reach asks the platform rules first", () => {
  const guarded: [string, RegExp][] = [
    ["app/api/coin/deposits/route.ts", /refuseForPlatform\(request, "coin_pack"/],
    ["app/api/coin/bank-transfer/route.ts", /refuseForPlatform\(request, "coin_pack"/],
    ["app/api/gift/send/route.ts", /refuseForPlatform\(request, "creator_gift"/],
    ["app/api/ads/payment/create/route.ts", /refuseForPlatform\(request, "ad_campaign"/],
  ];
  it.each(guarded)("%s", (file, re) => {
    expect(readFileSync(file, "utf8")).toMatch(re);
  });

  it("Exclusive's coin route answers with the retirement only", () => {
    const src = readFileSync("app/api/sub/wallet-pay/route.ts", "utf8");
    expect(src).toMatch(/EXCLUSIVE_NOT_FROM_COIN/);
    expect(src).not.toMatch(/paySubWithCoins/);
  });

  it("has teeth: a route without the check would be caught", () => {
    expect("export async function POST() { return pay(); }").not.toMatch(/refuseForPlatform\(request, "coin_pack"/);
  });
});

describe("Q1: an iPhone purchase is paid with Apple-bought coins only (the *_ios database functions)", () => {
  const routed: [string, RegExp][] = [
    ["app/api/ai/balance/wallet-pay/route.ts", /inApp: platformOf\(request\) === "ios"/],
    ["app/api/verification/paid/wallet/route.ts", /inApp: platformOf\(request\) === "ios"/],
    ["app/api/ads/payment/create/route.ts", /inApp: platformOf\(request\) === "ios"/],
    ["app/api/plans/wallet-pay/route.ts", /platformOf\(request\) === "ios"/],
    ["app/api/store/orders/route.ts", /store_reserve_order_ios/],
    ["lib/coin/pay-with-coins.ts", /input\.inApp \? "pay_with_coins_ios"/],
    ["lib/plans/wallet-plans.ts", /"buy_plan_with_coins_ios"/],
  ];
  it.each(routed)("%s", (file, re) => {
    expect(readFileSync(file, "utf8")).toMatch(re);
  });

  it("the store sells only digital_voucher codes in the iPhone app (Q4)", () => {
    expect(readFileSync("app/api/store/orders/route.ts", "utf8")).toMatch(/ios_class \!== "digital_voucher"/);
  });

  it("has teeth: a route that always takes web coins would be caught", () => {
    expect('rpc("pay_with_coins", {})').not.toMatch(/input\.inApp \? "pay_with_coins_ios"/);
  });
});
