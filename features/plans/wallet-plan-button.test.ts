import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined, prefetch: () => undefined }) }));
vi.mock("@/features/wallet/coin-glance", () => ({ invalidateCoinGlance: () => undefined }));

const { depositHref } = await import("./wallet-plan-button");
const src = readFileSync(join(process.cwd(), "features/plans/wallet-plan-button.tsx"), "utf8");

describe("🔴 Pro / Business from the wallet with too little balance opens the deposit page at once (owner, 2026-11-30)", () => {
  it("the deposit link carries the shortfall in dollars, in whole cents, never below one cent", () => {
    expect(depositHref(499, 120)).toBe("/wallet/deposit?amount=3.79");
    expect(depositHref(499, 0)).toBe("/wallet/deposit?amount=4.99");
    expect(depositHref(499, -50)).toBe("/wallet/deposit?amount=4.99");
    expect(depositHref(499, 499)).toBe("/wallet/deposit?amount=0.01");
    // the deposit page only accepts up to 2 decimals (app/(app)/wallet/deposit/page.tsx)
    expect(/^\d{1,6}(\.\d{1,2})?$/.test(depositHref(12_345, 6).split("=")[1]!)).toBe(true);
  });
  it("on the server's 'insufficient' answer a site plan navigates straight there — no message, no second tap", () => {
    expect(src).toMatch(/if \(j\?\.reason === "insufficient"\) \{[\s\S]*?if \(target === "site_plan"\) \{\s*setOpening\(true\);\s*router\.push\(depositHref\(j\.neededCents \?\? cents, j\.availableCents \?\? 0\)\);\s*return;/);
  });
  it("the decision is the server's, never a cached balance", () => {
    expect(src).not.toMatch(/keptCoinGlance|useCoinGlance/);
  });
  it("the deposit page is warmed as the finger lands, for Pro / Business only", () => {
    expect(src).toContain('const warmDeposit = target === "site_plan" ? () => router.prefetch("/wallet/deposit") : undefined;');
    expect(src).toContain("onPointerDown={warmDeposit}");
  });
  it("AI plans keep their existing message and top-up link", () => {
    expect(src).toContain("topUp: true");
    expect(src).toContain('href="/wallet/deposit"');
  });
});
