import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { TABS } from "./tabs";

const tabsDir = path.resolve(__dirname, "../../app/(tabs)");

describe("bottom navigation", () => {
  it("has exactly the five tabs from the brief, in order", () => {
    expect(TABS.map((t) => t.title)).toEqual(["Home", "Explore", "Create", "Messages", "Me"]);
  });

  it("points every tab at a real screen file", () => {
    for (const t of TABS) expect(existsSync(path.join(tabsDir, `${t.name}.tsx`)), t.name).toBe(true);
  });

  it("uses the system tab bar on iOS/Android (Liquid Glass on iOS 26), never a drawn imitation", () => {
    const native = readFileSync(path.join(tabsDir, "_layout.tsx"), "utf8");
    expect(native).toMatch(/from "expo-router\/native-tabs"/);
    expect(native).not.toMatch(/from "expo-router";/);
    expect(native).toMatch(/TABS\.map/);
  });

  it("keeps the web preview on the same tab list", () => {
    expect(readFileSync(path.join(tabsDir, "_layout.web.tsx"), "utf8")).toMatch(/TABS\.map/);
  });

  it("never lists Exclusive", () => {
    expect(TABS.some((t) => /exclusive/i.test(t.title + t.name))).toBe(false);
  });
});

/* "The profile me button is showing blank" (owner, 2026-12-19): the system tab bar draws a picture that fails as
   nothing, so the photo replaces the symbol only once it has actually loaded. */
describe("the Me tab never goes blank", () => {
  it("swaps in the photo only after it loads", () => {
    const native = readFileSync(path.join(__dirname, "../../app/(tabs)/_layout.tsx"), "utf8");
    expect(native).toContain("Image.prefetch(want)");
    expect(native).toContain("setLoaded(ok ? want : null)");
    expect(native).toContain("const face = want && loaded === want ? want : null;");
    expect(native).toContain('t.name === "profile" && face ?');
  });
});
