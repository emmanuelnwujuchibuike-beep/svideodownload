import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

/**
 * Owner, 2026-12-11 (replacing the 2026-11-05 Paystack / Flutterwave / crypto sheet): Subscribe opens the REGION page.
 * Africa → Korapay through the Exclusive checkout; the rest of the world → paid from the Frenz Coin wallet (crypto).
 */
describe("Subscribe opens the region page", () => {
  const hook = src("features/sub/subscribe-checkout.tsx");
  const subscribeFn = hook.slice(hook.indexOf("const subscribe = useCallback"), hook.indexOf("return { state, subscribe"));

  it("subscribe() opens the page — it never posts a checkout by itself", () => {
    expect(subscribeFn).toContain("region.open({");
    // the only posts live INSIDE the page's two buttons, as callbacks
    expect(subscribeFn).toContain('africa: () => postForCheckoutUrl("/api/sub/checkout", { creatorId, returnPath: "/exclusive" })');
    expect(subscribeFn).toContain('world: () => postWalletPay("/api/sub/wallet-pay", { creatorId, autoRenew: true }');
    expect(subscribeFn).not.toMatch(/\bfetch\(/);
  });

  it("Africa asks the server with region africa — the checkout route checks it against the device's own location", () => {
    expect(src("features/payments/use-payment-region.tsx")).toContain('JSON.stringify({ ...body, region: "africa" })');
    const route = src("app/api/sub/checkout/route.ts");
    expect(route).toContain("africaCheckout(");
  });

  it("a wallet short of coins offers a crypto deposit for the missing amount", () => {
    const gate = src("features/payments/region-gate.tsx");
    expect(gate).toContain("cryptoDepositHref(");
    const page = src("app/(app)/wallet/deposit/page.tsx");
    expect(page).toContain('q.method === "crypto"');
  });

  it("both Subscribe buttons render the page", () => {
    for (const f of ["features/sub/exclusive-feed.tsx", "features/sub/locked-reels.tsx"]) {
      const s = src(f);
      expect(s, f).toMatch(/const \{ state, subscribe(: checkout)?, sheet \} = useSubscribeCheckout\(\);/);
      expect(s, f).toContain("{sheet}");
    }
    expect(hook).toContain("sheet: region.gate");
  });
});
