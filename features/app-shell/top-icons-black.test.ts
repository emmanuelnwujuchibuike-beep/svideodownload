import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// Owner, 2026-11-28 (screenshot of the /downloads top over the alive hero): "use black on all this icons at the top and
// give the frenzsave text a black edges for more visibility".
const read = (f: string) => readFileSync(f, "utf8");

describe("the top bar reads over the hero", () => {
  it("the wallet is the page ink, not violet or a gradient (the ad megaphone left the bar on 2026-11-29)", () => {
    expect(read("features/app-shell/app-topbar.tsx")).not.toContain("<PromoteButton");
    const wallet = read("features/wallet/coin-entry.tsx");
    expect(wallet).toContain('stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="text-frenz-ink"');
    expect(wallet).not.toContain("frenz-wallet-glyph");
  });

  it("the Frenzsave wordmark has a thin black edge (light mode)", () => {
    expect(read("features/app-shell/app-topbar.tsx")).toContain('className="frenz-wordmark-edge font-brand text-gradient');
    const css = read("app/globals.css");
    // unindented = top level, outside @layer: a layered rule is dropped from a sheet whose pages never name the class
    // (it vanished from the landing's sheet while it sat in the components layer)
    expect(css).toMatch(/\n\.frenz-wordmark-edge \{\n {2}-webkit-text-stroke: 0\.5px #0b0b12;/);
    expect(css).toMatch(/\n\.dark \.frenz-wordmark-edge \{\n {2}-webkit-text-stroke: 0;/);
  });
});
