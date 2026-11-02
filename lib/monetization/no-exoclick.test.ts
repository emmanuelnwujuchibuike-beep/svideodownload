import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * ExoClick is gone (owner, 2026-11-01: "get exoclick out of my code or landing, I never used it and will never use
 * it"). Its components, settings, admin panel, zone routing and API branch were removed; the VAST route it shared
 * with HilltopAds is `/api/ads/vast` now. A stored ad row in its old format never serves (zone-resolution.ts keeps
 * only the formats in AD_FORMATS). This keeps it from coming back — comments may still tell the history.
 */
const ROOTS = ["app", "features", "components", "lib", "public"];

function code(src: string): string {
  return src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/([^:])\/\/.*$/gm, "$1");
}

export function exoclickIn(src: string): boolean {
  return /exoclick|exo_click|magsrv\.com/i.test(code(src));
}

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.(tsx?|mjs|js|css)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

describe("ExoClick is out of the code", () => {
  it("no source file names it or loads its ad server", () => {
    const hits = ROOTS.flatMap((r) => files(path.join(process.cwd(), r)))
      .filter((f) => exoclickIn(readFileSync(f, "utf8")))
      .map((f) => path.relative(process.cwd(), f).split(path.sep).join("/"));
    expect(hits).toEqual([]);
  }, 30_000);

  it("teeth: an import, a format string or its ad server are each caught; a comment is not", () => {
    expect(exoclickIn('import { ExoClickUnit } from "./exoclick-unit";')).toBe(true);
    expect(exoclickIn('if (a.format === "exoclick") return null;')).toBe(true);
    expect(exoclickIn('const src = "https://a.magsrv.com/ad-provider.js";')).toBe(true);
    expect(exoclickIn("/* ExoClick was removed on 2026-11-01 */ const x = 1;")).toBe(false);
  });

  it("the VAST route HilltopAds uses lives on under a neutral name", () => {
    const req = readFileSync(path.join(process.cwd(), "features/monetization/vast-interstitial/request.ts"), "utf8");
    expect(req).toContain("/api/ads/vast?zone=");
    expect(statSync(path.join(process.cwd(), "app/api/ads/vast/route.ts")).isFile()).toBe(true);
  });
});
