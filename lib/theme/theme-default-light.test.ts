import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

/*
  Owner, 2026-11-01: "make system the default theme on browser only, and on pwa the default theme should be white".
  (Replaces 2026-10-31's light-everywhere.) With no choice made, a browser tab follows the phone and the installed app
  is light. A stored "dark" is always kept; a stored light/system only when the toggle wrote it (every visit since
  2026-10-31 wrote "light" automatically). The pre-paint script and the React side must agree, or the theme flashes.
*/
const boot = readFileSync("features/app-shell/boot-splash.tsx", "utf8");
const layout = readFileSync("app/layout.tsx", "utf8");

function fakeStorage(init: Record<string, string>) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    dump: () => Object.fromEntries(m),
  };
}
const fakeWindow = (standalone: boolean) => ({ matchMedia: (q: string) => ({ matches: standalone && q.includes("standalone") }), navigator: {} });

/** The pre-paint script's own `dflt()` + `mode()`, run as written. */
function bootMode(store: ReturnType<typeof fakeStorage>, standalone: boolean, src = boot): string {
  const fn = /function dflt\(\)\{[\s\S]*?function mode\(\)\{[\s\S]*?\}catch\(e\)\{return dflt\(\)\}\}/.exec(src)?.[0];
  if (!fn) throw new Error("dflt()/mode() not found in THEME_JS");
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  return new Function("localStorage", "MODE", "window", `${fn}; return mode();`)(store, "frenz-theme-mode", fakeWindow(standalone)) as string;
}

// [case, storage, browser tab, installed app]
const CASES: [string, Record<string, string>, string, string][] = [
  ["a brand-new device", {}, "system", "light"],
  ["an automatic 'light' (every visit since 10-31 wrote one)", { "frenz-theme-mode": "light" }, "system", "light"],
  ["an automatic 'system' (old first visits)", { "frenz-theme-mode": "system" }, "system", "light"],
  ["Auto chosen with the toggle", { "frenz-theme-mode": "system", "frenz-theme-chosen": "1" }, "system", "system"],
  ["light chosen with the toggle", { "frenz-theme-mode": "light", "frenz-theme-chosen": "1" }, "light", "light"],
  ["a stored dark", { "frenz-theme-mode": "dark" }, "dark", "dark"],
];

describe("system in a browser, light in the installed app", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it.each(CASES)("boot script: %s → tab %s / app %s", (_name, init, tab, app) => {
    expect(bootMode(fakeStorage(init), false)).toBe(tab);
    expect(bootMode(fakeStorage(init), true)).toBe(app);
  });

  it("the default is never written back, so it keeps following the platform", () => {
    const store = fakeStorage({});
    bootMode(store, false);
    expect(store.dump()["frenz-theme-mode"]).toBeUndefined();
  });

  it.each(CASES)("React side: %s → tab %s / app %s (the same answer, so nothing flashes)", async (_name, init, tab, app) => {
    for (const [standalone, want] of [[false, tab], [true, app]] as const) {
      vi.resetModules();
      vi.stubGlobal("localStorage", fakeStorage(init));
      vi.stubGlobal("window", fakeWindow(standalone));
      const { getCachedThemeMode } = await import("./theme-mode-client");
      expect(getCachedThemeMode()).toBe(want);
    }
  });

  it("a choice made with the toggle is remembered as a choice", async () => {
    const store = fakeStorage({});
    vi.stubGlobal("localStorage", store);
    const { setThemeModeLocal } = await import("./theme-mode-client");
    setThemeModeLocal("light");
    expect(store.dump()).toMatchObject({ "frenz-theme-mode": "light", "frenz-theme-chosen": "1" });
    expect(bootMode(store, false)).toBe("light");
  });

  it("next-themes' own fallback stays light (THEME_JS always hands it the resolved theme first)", () => {
    expect(layout).toMatch(/defaultTheme="light"/);
  });

  it("teeth: the 10-31 light-everywhere default fails in a browser tab", () => {
    const old = boot.replace(/function dflt\(\)\{[\s\S]*?\}catch\(e\)\{return 'system'\}\}/, "function dflt(){return 'light'}");
    expect(bootMode(fakeStorage({}), false, old)).toBe("light");
    expect(bootMode(fakeStorage({}), false, old)).not.toBe(CASES[0]![2]);
  });
});
