import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { MAIN_LINK_WARM_SCRIPT } from "./scripts";

/*
  The subdomain → frenzsave.com links (owner, 2026-12-05): warmed after load, a spinner on tap. It must never become
  navigation runtime (no preventDefault, no history), never run before load, and never prefetch without a cap.
*/

const NAV_TAKEOVER = /preventDefault|pushState|replaceState|location\.(assign|replace|href\s*=)/;

describe("MAIN_LINK_WARM_SCRIPT", () => {
  it("is valid JavaScript", () => {
    expect(() => new Function(MAIN_LINK_WARM_SCRIPT)).not.toThrow();
  });

  it("only warms after load, is capped, respects Data Saver and stays off frenzsave.com", () => {
    expect(MAIN_LINK_WARM_SCRIPT).toContain('addEventListener("load",idle');
    expect(MAIN_LINK_WARM_SCRIPT).toContain("requestIdleCallback");
    expect(MAIN_LINK_WARM_SCRIPT).toMatch(/MAX=\d/);
    expect(MAIN_LINK_WARM_SCRIPT).toContain("saveData");
    expect(MAIN_LINK_WARM_SCRIPT).toContain("if(M.test(location.hostname))return");
    expect(MAIN_LINK_WARM_SCRIPT).not.toMatch(/setInterval/);
  });

  it("never takes over navigation", () => {
    expect(MAIN_LINK_WARM_SCRIPT).not.toMatch(NAV_TAKEOVER);
    // teeth: the guard sees a takeover
    expect(`${MAIN_LINK_WARM_SCRIPT}e.preventDefault();`).toMatch(NAV_TAKEOVER);
  });

  it("every subdomain page carries it — the plain-HTML sites and download.", () => {
    expect(readFileSync("lib/subsites/document.ts", "utf8")).toContain("MAIN_LINK_WARM_SCRIPT,");
    expect(readFileSync("app/(download)/download-site/layout.tsx", "utf8")).toContain("__html: MAIN_LINK_WARM_SCRIPT");
  });
});
