import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// owner, 2026-10-24: an Upgrade-to-Pro banner with the Pro price under the result card's Download button, one line only
const banner = readFileSync("features/monetization/result-pro-banner.tsx", "utf8");
const card = readFileSync("features/downloader/preview-card.tsx", "utf8");

describe("the result card's Pro banner", () => {
  it("sits on the result card AFTER the Download button", () => {
    const button = card.indexOf('data-ad-spot="download"');
    const placed = card.indexOf("<ResultProBanner");
    expect(button).toBeGreaterThan(0);
    expect(placed).toBeGreaterThan(button);
  });
  it("is free-visitors-only and reads the admin's Pro price, not a hardcoded one", () => {
    expect(banner).toContain("useShowAds()");
    // the same offer as the upgrade sheet (owner, 2026-11-27): Pro only, never Business, with the original crossed out
    expect(banner).toContain("const offer = useProOffer(show);");
    expect(banner).not.toMatch(/\$\d/);
    expect(banner).not.toMatch(/\.business\b/);
  });
  it("crosses out the original price and shows the sale % off, like the upgrade sheet (teeth: without the <s> it fails)", () => {
    const slashed = (src: string) => /offer\.off !== null && offer\.originalPrice \? \([\s\S]{0,80}<s [^>]*>\{offer\.originalPrice\}<\/s>/.test(src);
    expect(slashed(banner)).toBe(true);
    expect(slashed(banner.replace("<s ", "<span ").replace("</s>", "</span>"))).toBe(false);
    expect(banner).toContain("offer.showSale && offer.off !== null");
    const hook = readFileSync("features/monetization/use-pro-offer.ts", "utf8");
    expect(hook).toContain('fetch("/api/pricing")');
    expect(hook).toContain("price: j.pro.price, period: j.pro.period");
  });
  it("/api/pricing never serves a built-in price when the read fails, and is not baked at build time", () => {
    const route = readFileSync("app/api/pricing/route.ts", "utf8");
    expect(route).toContain('export const dynamic = "force-dynamic";');
    expect(route).not.toContain("export const revalidate");
    expect(route).toContain("const p = await readPricing();");
    expect(route).toMatch(/if \(!p\) return NextResponse\.json\(\{ error: "Prices unavailable" \}, \{ status: 503, headers: \{ "cache-control": "no-store" \} \}\);/);
    const lib = readFileSync("lib/monetization/pricing.ts", "utf8");
    expect(lib).toMatch(/export async function readPricing\(\): Promise<Pricing \| null> \{\s*if \(!hasSupabase\) return null;/);
  });
  it("one line, no feature list, and no claim Pro doesn't keep (Pro still sees the result-page ad)", () => {
    expect(banner).not.toMatch(/<ul|<li|PRO_HIGHLIGHTS/);
    expect(banner).toContain("No ads before your downloads, so files come faster — plus more across the app.");
    expect(banner).not.toMatch(/>[^<]*\b(100% )?ad-free\b/i);
  });
});
