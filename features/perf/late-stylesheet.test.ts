import { describe, expect, it } from "vitest";

import { placeCriticalFirst } from "./late-stylesheet";

/**
 * 2026-11-30 (the blank AI Generate button): React put the inlined first-paint CSS AFTER the full stylesheet, so its
 * bare `.hidden` beat every breakpoint rule. Measured on the build — head order on /downloads was
 * [fonts link, app.css link, frenz-critical style]. The inlined copy must end up before every other sheet.
 */
type FakeNode = { name: string; critical: boolean; sheet: boolean };

function fakeHead(names: string[]) {
  const nodes: FakeNode[] = names.map((n) => ({ name: n, critical: n.startsWith("critical"), sheet: n !== "meta" }));
  const wrap = (n: FakeNode) => ({
    n,
    compareDocumentPosition: (other: { n: FakeNode }) => (nodes.indexOf(other.n) > nodes.indexOf(n) ? 4 : 2),
  });
  const head = {
    querySelectorAll: (sel: string) =>
      sel.includes("frenz-critical") ? nodes.filter((x) => x.critical).map(wrap) : nodes.filter((x) => x.sheet).map(wrap),
    insertBefore: (s: { n: FakeNode }, anchor: { n: FakeNode }) => {
      nodes.splice(nodes.indexOf(s.n), 1);
      nodes.splice(nodes.indexOf(anchor.n), 0, s.n);
    },
  };
  // wrapped nodes compare by identity of `n`, so includes() must see the same objects
  const cache = new Map<FakeNode, ReturnType<typeof wrap>>();
  const stable = (n: FakeNode) => cache.get(n) ?? (cache.set(n, wrap(n)), cache.get(n)!);
  head.querySelectorAll = (sel: string) =>
    sel.includes("frenz-critical") ? nodes.filter((x) => x.critical).map(stable) : nodes.filter((x) => x.sheet).map(stable);
  return { head: head as unknown as HTMLHeadElement, order: () => nodes.map((x) => x.name) };
}

describe("the inlined first-paint CSS goes before every stylesheet", () => {
  it("the measured /downloads order: fonts, app.css, critical → critical first", () => {
    const h = fakeHead(["meta", "fonts.css", "app.css", "critical-downloads", "inline-other"]);
    placeCriticalFirst(h.head);
    expect(h.order()).toEqual(["meta", "critical-downloads", "fonts.css", "app.css", "inline-other"]);
  });

  it("two pages' copies keep their own order, both in front", () => {
    const h = fakeHead(["fonts.css", "critical-downloads", "app.css", "critical-profile"]);
    placeCriticalFirst(h.head);
    expect(h.order()).toEqual(["critical-downloads", "critical-profile", "fonts.css", "app.css"]);
  });

  it("already in front: nothing moves; no copy: nothing moves", () => {
    const a = fakeHead(["critical-landing", "fonts.css"]);
    placeCriticalFirst(a.head);
    expect(a.order()).toEqual(["critical-landing", "fonts.css"]);
    const b = fakeHead(["fonts.css", "app.css"]);
    placeCriticalFirst(b.head);
    expect(b.order()).toEqual(["fonts.css", "app.css"]);
  });

  it("teeth: leaving the order alone keeps the copy after the full sheet (the bug)", () => {
    const h = fakeHead(["fonts.css", "app.css", "critical-downloads"]);
    expect(h.order().indexOf("critical-downloads")).toBeGreaterThan(h.order().indexOf("app.css"));
  });
});
