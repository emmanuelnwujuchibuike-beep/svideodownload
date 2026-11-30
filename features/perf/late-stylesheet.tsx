"use client";

import { useEffect } from "react";

/**
 * Put the fast pages' inlined first-paint CSS (CriticalStyles, `data-precedence="frenz-critical"`) BEFORE every other
 * stylesheet in <head>.
 *
 * 🔴 2026-11-30 (owner: "the Ai Generate button is showing blank … fix all"). React orders hoisted stylesheets by the
 * precedence it saw FIRST, and Next's own sheets ("next" — the fonts in the root layout) are always seen first. So the
 * inlined copy always landed AFTER the full stylesheet, and its rules won every tie: its bare `.hidden{display:none}`
 * beat `sm:flex`, `min-[400px]:inline` and every other breakpoint rule it does not carry. Measured on the build at
 * 402 px: `hidden min-[400px]:inline` rendered display:none on /downloads and on any page reached from it — the blank
 * Generate button, and 55 other `hidden <breakpoint>:…` elements across the app.
 *
 * At the front, the inlined copy still paints the page before the full sheet exists (nothing else is there to
 * compete), and once the full sheet lands it cascades exactly as it does on every other page — the inlined rules only
 * fill in what it does not have. React inserts later sheets after the last one of their own group, so the order holds
 * for the rest of the visit.
 */
export function placeCriticalFirst(head: HTMLHeadElement): void {
  const critical = [...head.querySelectorAll('style[data-precedence="frenz-critical"]')];
  if (!critical.length) return;
  const anchor = [...head.querySelectorAll('link[rel="stylesheet"], style')].find((n) => !critical.includes(n));
  if (!anchor) return;
  for (const s of critical) {
    // only a copy that comes AFTER the first other sheet moves
    // 4 = Node.DOCUMENT_POSITION_FOLLOWING (a literal so the rule runs in the node test too)
    if (anchor.compareDocumentPosition(s) & 4) head.insertBefore(s, anchor);
  }
}

/**
 * The full stylesheet of a fast page (lib/perf/critical-css.ts), loaded after hydration so it never holds back the
 * first paint. It is the same sheet the page imported before — the same rules in the same order — so once it lands the
 * page cascades exactly as it always did, and the parts only the browser renders (menus, sheets, the batch panel)
 * are styled before anyone can open them.
 *
 * A plain `import()` from an effect, not `next/dynamic`: a dynamic() component reached in the render pass gets its
 * CSS preloaded as a render-blocking <link>, which is the request this exists to move off the first paint.
 */
export function LateStylesheet({ sheet }: { sheet: "entry" | "app" }) {
  useEffect(() => {
    placeCriticalFirst(document.head);
    void (sheet === "app" ? import("./late-app-css") : import("./late-entry-css")).then(() => placeCriticalFirst(document.head));
  }, [sheet]);
  return null;
}
