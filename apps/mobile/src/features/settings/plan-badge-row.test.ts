import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { planBadgeOn } from "./plan-badge";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("Settings → Profile: Show my plan badge (owner 2026-12-19)", () => {
  it("is on by default; only 'nobody' is off", () => {
    expect(planBadgeOn(undefined)).toBe(true);
    expect(planBadgeOn("everyone")).toBe(true);
    expect(planBadgeOn("followers")).toBe(true);
    expect(planBadgeOn("nobody")).toBe(false);
  });
  it("sits in the Profile group and writes the 0366 audience", () => {
    const settings = read("app/settings.tsx");
    const profile = settings.slice(settings.indexOf('<Group title="Profile">'), settings.indexOf('<Group title="Your profile hub">'));
    expect(profile).toContain("<PlanBadgeRow");
    expect(read("features/settings/PlanBadgeRow.tsx")).toMatch(/plan_badge_visibility: v \? "everyone" : "nobody"/);
  });
});
