import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { capsuleUnlockAt, HUB_GROUPS, HUB_ITEMS, opensIn } from "./hub-meta";

const ROOT = resolve(__dirname, "../../../../..");

describe("the app's profile hub", () => {
  it("lists exactly the sections the server serves, each in one group", () => {
    const route = readFileSync(resolve(ROOT, "app/api/v1/app/profile/hub/[key]/route.ts"), "utf8");
    const served = JSON.parse(/const APP_HUB_KEYS = (\[[^\]]+\])/.exec(route)![1]!) as string[];
    expect(HUB_ITEMS.map((i) => i.key).sort()).toEqual([...served].sort());
    const grouped = HUB_GROUPS.flatMap((g) => g.keys);
    expect(grouped.sort()).toEqual([...served].sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });
  it("a capsule opens at least an hour away, at local midnight", () => {
    const now = new Date(2026, 11, 19, 23, 30);
    const at = new Date(capsuleUnlockAt("1w", now));
    expect(at.getTime() - now.getTime()).toBeGreaterThan(60 * 60 * 1000);
    expect([at.getHours(), at.getMinutes(), at.getDate()]).toEqual([0, 0, 26]);
  });
  it("says when a locked capsule opens", () => {
    const now = Date.parse("2026-12-19T00:00:00Z");
    expect(opensIn("2026-12-20T00:00:00Z", now)).toBe("tomorrow");
    expect(opensIn("2027-01-18T00:00:00Z", now)).toBe("in 30 days");
    expect(opensIn("2031-12-19T00:00:00Z", now)).toBe("in 5 years");
  });
});

describe("every hub section can be opened", () => {
  it("the screen draws each key, and the stack knows the route (a missing case fails here)", () => {
    const screen = readFileSync(resolve(__dirname, "../../app/hub/[key].tsx"), "utf8");
    for (const i of HUB_ITEMS) expect(screen, i.key).toContain(`case "${i.key}":`);
    expect(readFileSync(resolve(__dirname, "../../app/_layout.tsx"), "utf8")).toContain('name="hub/[key]"');
  });
  it("your own reputation pill opens Reputation", () => {
    const pill = readFileSync(resolve(__dirname, "../profile/ReputationPill.tsx"), "utf8");
    expect(pill).toMatch(/own \? router\.push\("\/hub\/reputation"/);
  });
});

/* Owner 2026-12-19: "All these should be in a drop down menu, I only asked for the wallet and exclusive to be grid". */
describe("the profile hub is one dropdown, not tile rows", () => {
  const tiles = readFileSync(resolve(__dirname, "HubTiles.tsx"), "utf8");
  const profile = readFileSync(resolve(__dirname, "../../app/(tabs)/profile.tsx"), "utf8");
  it("starts closed, opens on a tap, and draws no sideways tile rows", () => {
    expect(tiles).toContain("useState(false)");
    expect(tiles).toContain("accessibilityState={{ expanded: open }}");
    expect(tiles).toMatch(/\{open\s*\?\s*HUB_GROUPS\.map/);
    expect(tiles).not.toContain("ScrollView");
  });
  it("Wallet and Exclusive stay the profile's only grid", () => {
    expect(profile).toContain("<WalletCard tile />");
    expect(profile.match(/<HubTiles\b/g)?.length).toBe(1);
  });
});
