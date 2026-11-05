import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

/**
 * Owner, 2026-11-05: "this subscribe button shouldn't automatically use paystack, it should open option of paystack,
 * Flutterwave and crypto".
 */
describe("Subscribe asks how to pay", () => {
  const hook = src("features/sub/subscribe-checkout.tsx");

  it("subscribe() opens the choice — it never posts a checkout by itself", () => {
    const subscribeFn = hook.slice(hook.indexOf("const subscribe = useCallback"), hook.indexOf("const sheet ="));
    expect(subscribeFn).toContain("setChoosing({ creatorId, totalCents })");
    expect(subscribeFn).not.toContain("/api/sub/checkout");
  });

  it("a card choice reaches the checkout WITH that provider; crypto opens the deposit with crypto picked", () => {
    expect(hook).toContain('body: JSON.stringify({ creatorId, returnPath: "/exclusive", provider: choice })');
    expect(hook).toContain('new URLSearchParams({ method: "crypto", next: "/exclusive" })');
    const page = src("app/(app)/wallet/deposit/page.tsx");
    expect(page).toContain('q.method === "crypto" && cryptoRails.length ? "crypto" : null');
    expect(page).toContain("/^\\d{1,6}(\\.\\d{1,2})?$/.test(q.amount)");
  });

  it("both Subscribe buttons render the sheet", () => {
    for (const f of ["features/sub/exclusive-feed.tsx", "features/sub/locked-reels.tsx"]) {
      const s = src(f);
      expect(s, f).toMatch(/const \{ state, subscribe(: checkout)?, sheet \} = useSubscribeCheckout\(\);/);
      expect(s, f).toContain("{sheet}");
    }
  });

  it("the sheet lists the SUBSCRIPTION checkout's own rails, plus crypto when deposits are on", () => {
    const opts = src("lib/payments/options.ts");
    expect(opts).toContain('const subRails = await usableRails("sub_purchase");');
    expect(opts).toContain('sub: offeredProviders({ purpose: "sub_purchase"');
    // the same routing call startSubCheckout makes — a list that drifted from it would offer a rail the checkout refuses
    expect(src("lib/sub/server.ts")).toContain('const usable = await usableRails("sub_purchase");');
    expect(src("app/api/payments/options/route.ts")).toContain("const crypto = cryptoDepositOptions(settings.frenzCoin).length > 0;");
    const sheet = src("features/sub/subscribe-pay-sheet.tsx");
    expect(sheet).toContain("opts?.sub?.length ? opts.sub");
    expect(sheet).toContain('onPick("crypto")');
  });
});
