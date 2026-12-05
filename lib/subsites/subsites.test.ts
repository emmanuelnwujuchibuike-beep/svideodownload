import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { SUBSITES } from "./registry";
import { mainHostOf, subsiteOf } from "./route";

/*
  The subdomain host pattern is written in three places that ship on every page or in every stylesheet decision —
  lib/ads-site/host.ts, features/app-shell/deferred-shell.tsx, lib/monetization/ad-free-routes.ts — because an import
  costs more than the pattern (lib/perf/budget.test.ts). These tests hold all three, and the CSS setup, to the registry.
*/
const code = (f: string) => readFileSync(f, "utf8");
const subs = SUBSITES.map((s) => s.sub).sort();

describe("the subsite registry and its every-page copies agree", () => {
  it("each inline host pattern names exactly the registered subdomains", () => {
    for (const f of ["lib/ads-site/host.ts", "features/app-shell/deferred-shell.tsx", "lib/monetization/ad-free-routes.ts"]) {
      const m = /\/\^\(([a-z|]+)\)\\\.\/i/.exec(code(f));
      expect(m, f).not.toBeNull();
      expect(m![1]!.split("|").sort(), f).toEqual(subs);
    }
  });

  it("every subsite is plain HTML: its own inlined CSS only, kept out of both app sheets, ad-free", () => {
    const adFree = code("lib/monetization/ad-free-routes.ts");
    const cssRoots = code("lib/subsites/css-roots.ts");
    const tw = code("tailwind.config.ts");
    for (const s of SUBSITES) {
      const name = s.folder.slice(1);
      expect(adFree, name).toContain(`|${name}`);
      expect(cssRoots, name).toContain(`"app/${name}"`);
      expect(tw, name).toContain(`"!./app/${name}/**"`);
      expect(code("lib/perf/css-entry.ts"), name).not.toContain(`"app/${name}"`);
      // the home is a route that renders its view through lib/subsites/document.ts — no layout, no React runtime
      expect(code(`app/${name}/route.ts`), name).toMatch(/subsiteResponse\(\w+_DOC/);
    }
  });

  it("teeth: an unregistered host is the main site", () => {
    expect(subsiteOf(SUBSITES, "frenzsave.com")).toBeNull();
    expect(subsiteOf(SUBSITES, "admin.frenzsave.com")).toBeNull();
    expect(subsiteOf(SUBSITES, "ai.frenzsave.com")?.folder).toBe("/ai-site");
    expect(mainHostOf("ai.frenzsave.com")).toBe("frenzsave.com");
  });

  it("no two sites share a host, a folder, a page path claim on the main host, or an old address", () => {
    expect(new Set(SUBSITES.map((s) => s.sub)).size).toBe(SUBSITES.length);
    expect(new Set(SUBSITES.map((s) => s.folder)).size).toBe(SUBSITES.length);
    const legacy = SUBSITES.flatMap((s) => Object.keys(s.legacy));
    expect(new Set(legacy).size).toBe(legacy.length);
  });
});
