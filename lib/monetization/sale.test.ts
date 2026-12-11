import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { cleanSale, formatCountdown, percentOff, priceAmount, saleEndsAt } from "./sale";

/*
  Owner, 2026-11-27: the daily-limit Upgrade to Pro — full screen, straight to checkout, a Season 50% off, the admin's
  original price crossed out beside the current one, and a 12-hour "ending soon" countdown that starts again each time
  it ends.
*/
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const H = 3_600_000;

describe("the % off is worked out from the two real prices — never typed in", () => {
  it("$9.98 → $4.99 is 50% off; naira with commas works", () => {
    expect(percentOff({ price: "$4.99", originalPrice: "$9.98" })).toBe(50);
    expect(percentOff({ price: "₦2,500", originalPrice: "₦5,000" })).toBe(50);
    expect(priceAmount("₦12,500.50")).toBe(12500.5);
  });
  it("teeth: no original, or an original that is not higher, is no sale", () => {
    expect(percentOff({ price: "$4.99", originalPrice: "" })).toBeNull();
    expect(percentOff({ price: "$4.99", originalPrice: "$4.99" })).toBeNull();
    expect(percentOff({ price: "$4.99", originalPrice: "$3.00" })).toBeNull();
  });
});

describe("the countdown", () => {
  it("a running countdown is kept; one that has ended starts again (the owner's reset)", () => {
    const now = 1_000_000_000_000;
    expect(saleEndsAt(now + 5 * H, 12, now)).toBe(now + 5 * H);
    expect(saleEndsAt(now - 1, 12, now)).toBe(now + 12 * H);
    expect(saleEndsAt(null, 12, now)).toBe(now + 12 * H);
    // a tampered / stale value beyond the window is replaced
    expect(saleEndsAt(now + 99 * H, 12, now)).toBe(now + 12 * H);
    expect(formatCountdown(12 * H - 2000)).toBe("11:59:58");
  });
  it("the sale is off unless switched on; label and hours are bounded", () => {
    expect(cleanSale(undefined)).toEqual({ enabled: false, label: "Season sale", hours: 12 });
    expect(cleanSale({ enabled: true, label: "  Black Friday  ", hours: 500 })).toEqual({ enabled: true, label: "Black Friday", hours: 12 });
  });
});

describe("wired", () => {
  it("a FREE member at the daily limit gets the full-screen sheet; a paid plan the plain message", () => {
    const m = src("features/downloads/manager.ts");
    // owner 12-01: the sheet is told which limit (day or week) was reached
    expect(m).toContain("if (isFree) requestUpgradeSheet(/^Weekly/.test(reason) ? \"week\" : \"day\");");
    expect(src("features/app-shell/deferred-shell.tsx")).toContain("<UpgradeProTrigger />");
  });
  it("the sheet: every Pro feature, the real prices, the countdown, and straight to checkout", () => {
    const s = src("features/monetization/upgrade-pro-sheet.tsx");
    expect(s).toContain("PRO_FEATURES.map(");
    expect(s).toContain('<UpgradeButton\n              plan="pro"');
    expect(s).toContain("Ending soon");
    // the numbers and the clock come from the one shared hook (also the earn-credits card's)
    expect(s).toContain("const offer = useProOffer();");
    expect(src("features/monetization/use-pro-offer.ts")).toContain("showSale: sale.enabled && off !== null");
    // teeth: never the pricing page
    expect(s).not.toContain('href="/pricing"');
    // 2026-12-11: through the region page — Africa to the Pro checkout (Korapay), the rest of the world from the wallet
    expect(src("features/monetization/upgrade-button.tsx")).toContain('africa: () => postForCheckoutUrl("/api/checkout", { plan })');
  });
  /*
    Owner, 2026-11-27: "pro and above users … should see the modal with only earn credit content on it and no full
    screen. Same with free users but the earn credit / upgrade modal should not be liquid transparent glass, rather it
    should use the same gradient style as the Frenz AI and Wallpaper button."
  */
  it("the earn-credits card: the soft gradient (not glass), never full screen; the Pro offer only for FREE plans", () => {
    const b = src("features/rewards/referral-banner.tsx");
    expect(b).toContain('className="referral-banner fz-soft pointer-events-auto');
    expect(b).not.toContain("ai-glass");
    expect(b).toContain('aria-modal="false"');
    expect(b).toContain('{ready && plan === "free" ? <ProOfferStrip /> : null}');
    expect(b).toContain('<UpgradeButton plan="pro"');
  });
  it("the admin sets the original prices and the sale; /pricing crosses the original out too", () => {
    expect(src("app/api/admin/pricing/route.ts")).toContain("originalPrice: z.string().trim().max(20).optional(),");
    // owner 12-01: the settings-kit layout — the row "Original price", hint "Shown crossed out"
    expect(src("features/admin/pricing-editor.tsx")).toContain('<SettingRow label="Original price" hint="Shown crossed out. Empty = none.">');
    expect(src("app/(marketing)/pricing/page.tsx")).toContain("percentOff(t) !== null ? t.originalPrice : undefined");
  });
});
