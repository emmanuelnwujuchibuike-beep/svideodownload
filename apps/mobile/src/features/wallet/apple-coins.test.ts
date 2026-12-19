import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { APPLE_COINS_NOTE, coinPacks, mayFinish, resultLine } from "./apple-coins";

const src = (p: string) => readFileSync(resolve(__dirname, p), "utf8");

describe("Frenz Coins on iPhone come from Apple only (App Store 3.1.1)", () => {
  it("offers only enabled coin packs, smallest first, and nothing while Apple purchases are off", () => {
    const view = {
      enabled: true,
      products: [
        { productId: "com.frenzsave.app.coins.1000", kind: "coin_pack", coinCents: 1000, plan: null },
        { productId: "com.frenzsave.app.ai.pro", kind: "ai_plan", coinCents: null, plan: "pro" },
        { productId: "com.frenzsave.app.coins.500", kind: "coin_pack", coinCents: 500, plan: null },
        { productId: "com.frenzsave.app.coins.0", kind: "coin_pack", coinCents: 0, plan: null },
      ],
    };
    expect(coinPacks(view).map((p) => p.productId)).toEqual(["com.frenzsave.app.coins.500", "com.frenzsave.app.coins.1000"]);
    expect(coinPacks({ ...view, enabled: false })).toEqual([]);
    expect(coinPacks(null)).toEqual([]);
  });

  it("closes a transaction only when the server says so", () => {
    expect(mayFinish({ ok: true, finish: true, status: "granted" })).toBe(true);
    expect(mayFinish({ ok: false, finish: false, reason: "unavailable" })).toBe(false);
    expect(mayFinish(undefined)).toBe(false);
    expect(resultLine({ ok: true, finish: true, status: "granted" }).tone).toBe("success");
    expect(resultLine({ ok: false, finish: false, error: "Later" }).tone).toBe("info");
  });

  it("the wallet never opens the web checkout on iPhone, and the sheet links nowhere else", () => {
    const wallet = src("../../app/wallet.tsx");
    expect(wallet).toMatch(/coin\.deposits\.enabled && !ios \? <Button label="Add Frenz Coins"/);
    expect(wallet).toMatch(/<AddCoinsSheet visible=\{adding && !ios\}/);
    // teeth: an ungated button fails
    expect('{coin.deposits.enabled ? <Button label="Add Frenz Coins"').not.toMatch(/coin\.deposits\.enabled && !ios/);
    const sheet = src("./GetCoinsSheet.tsx") + src("./storekit.ts");
    expect(sheet).not.toMatch(/openCheckout|openExternal|Linking|WebBrowser|https?:\/\//);
    // the price shown is Apple's own, and the purchase is tied to the account the server checks
    expect(sheet).toMatch(/product\.displayPrice/);
    expect(sheet).toMatch(/appAccountToken: userId/);
    expect(APPLE_COINS_NOTE).toMatch(/can't be withdrawn/);
  });
});
