import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { adDiscountOf, summarizeCatalog } from "./public-summary";

/*
  Owner, 2026-11-29: "put a 50% off discount on it [the Advertise on Frenz button] … so they know there's a discount".
  There was no 50% discount anywhere (no live promotion; only 5–30% volume discounts), so the owner chose: the tag shows
  the LIVE promotion from Admin → Ads promotions, and nothing when none is live. A number nobody can buy at is never shown.
*/
const promo = (discount_percent: number, ends_at: string | null = null) => ({ id: "p", name: "Launch", description: null, placement_code: null, duration_id: null, discount_percent, extra_days: 0, starts_at: null, ends_at });

describe("the Advertise on Frenz discount tag is only ever a real, live promotion", () => {
  it("a live 50% promotion → 50", () => {
    expect(adDiscountOf({ enabled: true, placements: [], promotion: { name: "Launch", extraDays: 0, discountPercent: 50, endsAt: "2026-12-31T00:00:00Z" } })).toEqual({ percent: 50, endsAt: "2026-12-31T00:00:00Z" });
  });

  it("teeth: no promotion, advertising off, an ended promotion or extra days only → no tag", () => {
    expect(adDiscountOf({ enabled: true, placements: [], promotion: null })).toBeNull();
    expect(adDiscountOf({ enabled: false, placements: [], promotion: { name: "x", extraDays: 0, discountPercent: 50, endsAt: null } })).toBeNull();
    expect(adDiscountOf({ enabled: true, placements: [], promotion: { name: "x", extraDays: 7, discountPercent: 0, endsAt: null } })).toBeNull();
    const now = Date.parse("2026-11-29T12:00:00Z");
    const ended = summarizeCatalog({ settings: { ads_enabled: true }, formats: [], placements: [], durations: [], prices: [], promotions: [promo(50, "2026-11-28T00:00:00Z")] }, now);
    expect(adDiscountOf(ended)).toBeNull();
  });

  it("the pages read it when they are built, the button shows it and nothing else", () => {
    const button = readFileSync("features/downloads/promote-button.tsx", "utf8");
    expect(button).toContain("{pct ? <DiscountBadge percent={pct} endsAt={discount?.endsAt ?? null} /> : null}");
    expect(button).not.toMatch(/50% OFF|"50"/);
    for (const f of ["components/landing/hero.tsx", "app/(app)/downloads/page.tsx"]) expect(readFileSync(f, "utf8"), f).toContain("getAdDiscount(),");
    // an ended promotion is never shown: the badge checks the end itself (the pages are static)
    const badge = readFileSync("features/downloads/discount-badge.tsx", "utf8");
    expect(badge).toContain("if (left <= 0) {");
    expect(badge).toContain("if (over) return null;");
    // saving a promotion rebuilds the static pages, so the badge appears without a deploy
    expect(readFileSync("app/api/admin/ads/pricing/route.ts", "utf8")).toContain('revalidatePath("/", "layout");');
  });
});
