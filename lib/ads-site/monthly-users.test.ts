import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { cleanMonthlyUsers, monthlyUsersLine } from "./monthly-users-line";

/*
  Owner, 2026-12-05: the ad landing's four measured figures go; one line, "Over ___ users monthly", with the number set
  in Admin → Ads → Monthly users. 0 / unset shows nothing.
*/

describe("Over ___ users monthly", () => {
  it("reads as one line with a grouped number, and nothing when unset", () => {
    expect(monthlyUsersLine(50000)).toBe("Over 50,000 users monthly");
    expect(monthlyUsersLine(0)).toBeNull();
    expect(cleanMonthlyUsers("1,200,000")).toBe(1_200_000);
    // teeth: nonsense never becomes a figure
    for (const bad of [-5, "abc", null, undefined, Number.NaN]) expect(cleanMonthlyUsers(bad)).toBe(0);
  });

  it("the ad landing shows the line and no longer the measured-figures grid", () => {
    const home = readFileSync("app/ads-site/view.tsx", "utf8");
    expect(home).toContain("monthlyUsersLine(");
    expect(home).not.toMatch(/AudienceStrip/);
    expect(readFileSync("features/ads-site/blocks.tsx", "utf8")).not.toMatch(/people visited in the last 30 days|countries with regular visitors/);
  });

  it("has its own admin tab", () => {
    const admin = readFileSync("app/admin/page.tsx", "utf8");
    expect(admin).toMatch(/id: "monthly-users", label: "Monthly users", content: <MonthlyUsersEditorLazy \/>/);
  });
});
