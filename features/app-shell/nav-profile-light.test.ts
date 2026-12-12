import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const nav = readFileSync("features/app-shell/mobile-nav.tsx", "utf8");

// Owner, 2026-10-31: no profile picture on the nav's profile button — every page with the bar stays lighter.
function light(src: string): boolean {
  // since 2026-12-12 Profile is a tab like the others (owner): the line ProfileIcon, never a photo
  const button = src.match(/<NavTab label="Me"[^>]*\/>/)?.[0] ?? "";
  return (
    button.length > 0 &&
    !/<img\b|avatarUrl/.test(button) &&
    !/avatarUrl/.test(src.match(/const \{[^}]*\} = useEntitlements\(\);/)?.[0] ?? "avatarUrl") &&
    /icon=\{ProfileIcon\}/.test(button)
  );
}

describe("the nav's profile button carries no photo", () => {
  it("holds", () => {
    expect(light(nav)).toBe(true);
  });
  it("has teeth", () => {
    expect(light(nav.replace("const { handle, ready } = useEntitlements();", "const { handle, ready, avatarUrl } = useEntitlements();"))).toBe(false);
    expect(light(nav.replace("icon={ProfileIcon} activeIcon", "icon={ProfileIcon} avatarUrl={avatarUrl} activeIcon"))).toBe(false);
  });
});
