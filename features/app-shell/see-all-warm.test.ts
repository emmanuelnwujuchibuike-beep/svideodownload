import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { SEE_ALL_WARM_MAX, seeAllHrefs } from "./see-all-warm";

const a = (text: string, href: string) => ({ textContent: text, getAttribute: () => href }) as unknown as HTMLAnchorElement;
const page = (...links: HTMLAnchorElement[]) => ({ querySelectorAll: () => links }) as unknown as ParentNode;
const O = "https://www.frenzsave.com";

describe('"See all" warm-up (owner 2026-11-02: one at a time, from the top)', () => {
  it("keeps page order — top first", () => {
    expect(seeAllHrefs(page(a("See all", "/explore"), a(" See  all ", "/sounds"), a("See all", "/friends")), O, "/home")).toEqual(["/explore", "/sounds", "/friends"]);
  });

  it("only real See all links, same site, once each, never the page you're on", () => {
    const hrefs = seeAllHrefs(
      page(a("Open", "/x"), a("See all", "https://evil.example/x"), a("See all", "/home"), a("See all", "/explore?sort=trending"), a("See all", "/explore?sort=trending")),
      O,
      "/home",
    );
    expect(hrefs).toEqual(["/explore?sort=trending"]);
  });

  it("never more than the cap per page view — no burst", () => {
    const many = Array.from({ length: 20 }, (_, i) => a("See all", `/p${i}`));
    expect(seeAllHrefs(page(...many), O, "/")).toHaveLength(SEE_ALL_WARM_MAX);
  });

  it("each one goes through the one-at-a-time queue, skipped on a slow connection", () => {
    const nav = readFileSync("features/app-shell/mobile-nav.tsx", "utf8");
    expect(nav).toContain("seeAllHrefs(document, window.location.origin, here).map((h) => afterPageLoad(() => router.prefetch(h)))");
    // loaded on demand, never in a first load (landing / Download weight)
    expect(nav).toContain('import("@/features/app-shell/see-all-warm")');
    expect(nav).not.toMatch(/^import [^;]*see-all-warm/m);
    expect(readFileSync("features/app-shell/warm-routes.ts", "utf8")).not.toContain("seeAllHrefs");
    const block = nav.slice(nav.indexOf("Every \"See all\" on the page warms too"));
    expect(block.indexOf("if (isSlowConnection()) return;")).toBeGreaterThan(-1);
  });
});
