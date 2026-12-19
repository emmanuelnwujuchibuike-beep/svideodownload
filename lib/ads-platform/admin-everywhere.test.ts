import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/platform/config-audit", () => ({ recordConfigChange: vi.fn() }));

const { everywhereProblem, everywherePatchSchema } = await import("./admin-everywhere");

const price = (enabled: boolean) => ({ durationId: "d", priceMinor: 5000, enabled });

describe("Promote a post — the owner's switch and price", () => {
  it("it can't go on sale with nothing to sell", () => {
    expect(everywhereProblem({ enabled: true, viewsRatePer1000Minor: null, prices: [] })).toMatch(/Set a price/);
    expect(everywhereProblem({ enabled: true, viewsRatePer1000Minor: null, prices: [price(false)] })).toMatch(/Set a price/);
  });
  it("a live price or a views rate is enough; off is always allowed", () => {
    expect(everywhereProblem({ enabled: true, viewsRatePer1000Minor: null, prices: [price(true)] })).toBeNull();
    expect(everywhereProblem({ enabled: true, viewsRatePer1000Minor: 300, prices: [] })).toBeNull();
    expect(everywhereProblem({ enabled: false, viewsRatePer1000Minor: null, prices: [] })).toBeNull();
  });
  it("teeth: a free or fractional price, or an unknown field, is refused before the database", () => {
    expect(everywherePatchSchema.safeParse({ price: { durationId: "00000000-0000-4000-8000-000000000000", priceMinor: 0, enabled: true } }).success).toBe(false);
    expect(everywherePatchSchema.safeParse({ price: { durationId: "00000000-0000-4000-8000-000000000000", priceMinor: 12.5, enabled: true } }).success).toBe(false);
    expect(everywherePatchSchema.safeParse({ currency: "NGN" }).success).toBe(false);
    expect(everywherePatchSchema.safeParse({ enabled: true, viewsRatePer1000Minor: null }).success).toBe(true);
  });
  it("is on the admin route and the panel", () => {
    const route = readFileSync("app/api/admin/ads/platform/route.ts", "utf8");
    expect(route).toContain("everywhere: everywherePatchSchema.optional()");
    expect(route).toContain("saveEverywhere(db, gate.user.id");
    expect(readFileSync("features/admin/ad-platform-controls.tsx", "utf8")).toContain("<EverywherePricing");
  });
});
