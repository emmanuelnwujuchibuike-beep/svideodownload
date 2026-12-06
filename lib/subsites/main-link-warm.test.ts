import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { MAIN_LINK_WARM_SCRIPT, SUBSITE_NAV_SCRIPT } from "./scripts";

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

/*
  In-page navigation on the plain-HTML subdomains (owner, 2026-12-05: "full browser reload instead of instant tap and
  open"). Only on those sites, only same-origin pages, and a full load whenever anything is unexpected.
*/
describe("SUBSITE_NAV_SCRIPT", () => {
  it("is valid JavaScript and runs once per tab", () => {
    expect(() => new Function(SUBSITE_NAV_SCRIPT)).not.toThrow();
    expect(SUBSITE_NAV_SCRIPT).toContain("if(window.__fzNav)return;window.__fzNav=1;");
    expect(MAIN_LINK_WARM_SCRIPT).toContain("if(window.__fzWarm)return;window.__fzWarm=1;");
  });

  it("only handles this origin's pages and falls back to a normal load on any failure", () => {
    expect(SUBSITE_NAV_SCRIPT).toContain("if(u.origin!==location.origin)return null;");
    expect(SUBSITE_NAV_SCRIPT).toContain("if(push)location.href=u.href;else location.reload()");
    // a page with different styles is never swapped in
    expect(SUBSITE_NAV_SCRIPT).toContain('if(sig(doc)!==mine||!doc.body)throw new Error("y");');
    expect(SUBSITE_NAV_SCRIPT).not.toMatch(/setInterval/);
  });

  it("re-runs the page's own scripts but never a site-wide one (the me. player would open twice)", () => {
    expect(SUBSITE_NAV_SCRIPT).toContain('o.hasAttribute("data-fz-once")');
    const doc = readFileSync("lib/subsites/document.ts", "utf8");
    expect(doc).toContain("{ js: site.script ?? \"\", once: true },");
    expect(doc).toContain("{ js: SUBSITE_NAV_SCRIPT, once: true },");
    expect(doc).toContain('<script${s.once ? " data-fz-once" : ""}>');
  });

  it("is never on download. (an app page: next/link is its router) nor frenzsave.com", () => {
    expect(readFileSync("app/(download)/download-site/layout.tsx", "utf8")).not.toContain("SUBSITE_NAV_SCRIPT");
    expect(readFileSync("features/download-site/chrome.tsx", "utf8")).toContain("link: NextLink,");
    // teeth: the fallback check sees a removed fallback
    expect(SUBSITE_NAV_SCRIPT.replace("location.href=u.href", "")).not.toContain("if(push)location.href=u.href");
  });
});
