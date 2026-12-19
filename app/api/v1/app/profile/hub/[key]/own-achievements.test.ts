import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/*
  owner 2026-12-19: the app's Achievements page said "This section isn't available". The route read achievements
  through readHubSection, whose visitor gate hides the module until something is earned — so the OWNER got a 404.
  Achievements must come from readOwnAchievements (owner-only, no visitor gate).
*/
const route = readFileSync(resolve(__dirname, "route.ts"), "utf8");
const hub = readFileSync(resolve(__dirname, "../../../../../../../lib/profile/hub-data.ts"), "utf8");

describe("the app's own Achievements", () => {
  it("is read without the visitor gate, before the generic section read", () => {
    const own = route.indexOf("readOwnAchievements(handle, user.id)");
    const generic = route.indexOf("readHubSection(handle, key, user.id)");
    expect(own).toBeGreaterThan(-1);
    expect(own).toBeLessThan(generic);
    expect(route.slice(route.indexOf('if (key === "achievements")'), generic)).toContain("return noStore(");
  });
  it("readOwnAchievements is owner-only and skips the layout gate", () => {
    const fn = hub.slice(hub.indexOf("export async function readOwnAchievements"), hub.indexOf("/* ───────────────────────────── engine keys"));
    expect(fn).toMatch(/if \(!profile\.isOwner\) return \{ ok: false, status: 403 \}/);
    expect(fn).not.toMatch(/resolveProfileLayout|engineSubstance/);
  });
});
