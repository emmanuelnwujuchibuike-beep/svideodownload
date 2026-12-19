import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Alert: { alert: vi.fn() }, Linking: { openURL: vi.fn() } }));
vi.mock("expo-web-browser", () => ({ openBrowserAsync: vi.fn(), WebBrowserPresentationStyle: { PAGE_SHEET: "pageSheet" } }));
vi.mock("@/lib/api", () => ({ getApi: () => ({ webHandoff: vi.fn() }) }));

const { leaveText, siteOf } = await import("./leave");

/* Owner 2026-12-18: never a website without a warning first. Only leave.ts may open a browser; sign-in is iOS's own sheet. */
const SRC = resolve(__dirname, "../..");
const ALLOWED = new Set(["features/links/leave.ts", "auth/oauth.ts"]);
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.tsx?$/.test(f) && !f.includes(".test.") ? [join(dir, f)] : []));
const opensDirectly = (src: string) => /openBrowserAsync\(|Linking\.openURL\(/.test(src);

describe("leaving the app", () => {
  it("only the warning helper opens a browser", () => {
    const bad = files(SRC).filter((f) => !ALLOWED.has(relative(SRC, f)) && opensDirectly(readFileSync(f, "utf8"))).map((f) => relative(SRC, f));
    expect(bad).toEqual([]);
  });
  it("the check has teeth", () => {
    expect(opensDirectly("void WebBrowser.openBrowserAsync(url)")).toBe(true);
    expect(opensDirectly("void Linking.openURL(p.website)")).toBe(true);
    expect(opensDirectly("void openExternal(url)")).toBe(false);
  });
  it("names where the person is going, and refuses anything that isn't a web link", () => {
    expect(siteOf("https://www.frenzsave.com/ai/text-to-video")).toBe("frenzsave.com");
    expect(siteOf("javascript:alert(1)")).toBeNull();
    expect(leaveText("frenzsave.com").body).toContain("frenzsave.com");
    expect(leaveText("frenzsave.com").title).toMatch(/leaving/);
  });
  it("🔴 checkout opens in the in-app sheet with no leaving notice (owner 2026-12-18)", () => {
    const sheet = readFileSync(join(SRC, "features/wallet/AddCoinsSheet.tsx"), "utf8");
    expect(sheet).toMatch(/openCheckout\(dep\.url\)/);
    expect(sheet).not.toMatch(/confirmLeave\(|openExternal\(/);
    const leave = readFileSync(join(SRC, "features/links/leave.ts"), "utf8");
    const checkout = leave.slice(leave.indexOf("export async function openCheckout"));
    expect(checkout).toMatch(/PAGE_SHEET/);
    expect(checkout).not.toMatch(/Linking\.openURL/);
  });
});
