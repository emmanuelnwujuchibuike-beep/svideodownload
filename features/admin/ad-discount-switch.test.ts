import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
  Owner, 2026-11-29: "I couldn't find the discount set up in admin dashboard. I told you always give features its own tab
  in the admin dashboard … the discount should be 1 switch that applies on all slots, no much set up, only discount
  amount, expire date, on and off".
*/
const tab = readFileSync("features/admin/ad-discount-switch.tsx", "utf8");
const page = readFileSync("app/admin/page.tsx", "utf8");

describe("the ad discount has its own admin tab: one switch, a percentage, an end date", () => {
  it("its own tab under Ad placements", () => {
    expect(page).toContain('{ id: "discount", label: "Discount", content: <AdDiscountSwitchLazy /> },');
    expect(readFileSync("features/admin/ad-growth-controls-lazy.tsx", "utf8")).toContain('import("./ad-discount-switch")');
  });

  it("every slot and every length — no placement, no duration, no extra days, starts now", () => {
    expect(tab).toContain("placementId: null,");
    expect(tab).toContain("durationId: null,");
    expect(tab).toContain("extraDays: 0,");
    expect(tab).toContain("startsAt: null,");
    // only the amount, the end and on/off come from the admin
    expect(tab).toContain("discountPercent: pct,");
    expect(tab).toContain("endsAt: ends,");
    expect(tab).toContain("enabled: nextOn,");
    expect(tab).toContain('role="switch"');
  });

  it("it edits its own row only — found by name — and the save rebuilds the landing so the badge follows", () => {
    expect(tab).toContain('export const ALL_SLOT_DISCOUNT_NAME = "All-slot discount";');
    expect(tab).toContain("(j.promotions ?? []).find((p) => p.name === ALL_SLOT_DISCOUNT_NAME)");
    expect(tab).toContain("...(id ? { id } : {}),");
    expect(readFileSync("app/api/admin/ads/pricing/route.ts", "utf8")).toContain('revalidatePath("/", "layout");');
  });

  it("teeth: a past end date or a silly percentage is refused before it is sent", () => {
    expect(tab).toContain('if (!(pct >= 1 && pct <= 90)) return setMsg({ ok: false, text: "Choose a discount between 1% and 90%." });');
    expect(tab).toContain('if (ends && Date.parse(ends) <= Date.now()) return setMsg({ ok: false, text: "The end date is in the past." });');
  });
});
