import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { isBottomNavPage, isEntryPage } from "./ios-install-prompt";

/** Landing brief §31 (2026-10-08): the install card never covers a CTA or the home bar. */
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("install card placement", () => {
  it("clears the bottom nav plus the safe-area inset", () => {
    expect(src("features/notifications/ios-install-prompt.tsx")).toContain("bottom-[calc(5rem+env(safe-area-inset-bottom))]");
  });

  it("stays off the ad application and payment pages", () => {
    const s = src("features/notifications/ios-install-prompt.tsx");
    expect(s).toContain('p.startsWith("/advertise/create")');
    expect(s).toContain('p.startsWith("/advertise/payment")');
  });

  it("is mounted in the app shell, never by the marketing group (landing, downloaders, /advertise)", () => {
    expect(src("app/(app)/layout.tsx")).toContain("<AppOverlays />");
    expect(src("app/(marketing)/layout.tsx")).not.toContain("AppOverlays");
    expect(src("app/(marketing)/layout.tsx")).not.toContain("InstallPromptMount");
    expect(src("app/(marketing)/page.tsx")).not.toContain("InstallPromptMount");
  });

  /* Owner, 2026-11-01: on entering any bottom-nav page — never the landing or the download page. */
  it("shows on every bottom-nav tab page, guests' tabs outside the app shell included", () => {
    for (const p of ["/home", "/friends", "/history", "/messages", "/profile", "/u/emily", "/u/emily/"]) {
      expect(isBottomNavPage(p), p).toBe(true);
      expect(isEntryPage(p), p).toBe(false);
    }
    expect(src("app/(marketing)/history/layout.tsx")).toContain("<InstallPromptMount />");
    expect(src("app/(marketing)/profile/page.tsx")).toContain("<InstallPromptMount />");
  });

  it("never on the landing or the download page, and a tab's sub-pages are not tab pages", () => {
    for (const p of ["/", "/downloads", "/downloads/abc"]) expect(isEntryPage(p), p).toBe(true);
    for (const p of ["/messages/abc", "/u/emily/followers", "/home/x", "/", "/downloads"]) expect(isBottomNavPage(p), p).toBe(false);
    expect(src("features/notifications/ios-install-prompt.tsx")).toContain("isEntryPage(p)");
  });

  it("never paints a blur layer inside its rounded card (iOS shows it as a square corner)", () => {
    const s = src("features/notifications/ios-install-prompt.tsx");
    expect(s).not.toMatch(/className="[^"]*\bblur-(sm|md|lg|xl|2xl|3xl)\b/);
    expect(s).not.toMatch(/backdrop-blur/);
  });
});
