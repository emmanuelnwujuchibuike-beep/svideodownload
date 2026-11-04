import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const nav = readFileSync("features/app-shell/mobile-nav.tsx", "utf8");
const drag = readFileSync("features/app-shell/nav-drag.ts", "utf8");

// Owner, 2026-10-31: the glass nav "must not break fast navigation" nor "the landing weight or lcp".
function safe(navSrc: string, dragSrc: string): boolean {
  return (
    // the drag module is never a static import of the nav (it would ship on every cold entry)
    !/^import [^;]*nav-drag/m.test(navSrc) &&
    /import\("@\/features\/app-shell\/nav-drag"\)/.test(navSrc) &&
    // and it loads after the page has loaded, when idle
    /document\.readyState === "complete"/.test(navSrc) &&
    /requestIdleCallback/.test(navSrc) &&
    // a tap stays the link's own: capture only after the slop, a drag opens the tab by clicking its real link
    /if \(Math\.abs\(e\.clientX - startX\) < SLOP\) return;\s*moved = true;\s*try \{\s*nav\.setPointerCapture/.test(dragSrc) &&
    /if \(!dragged\) return;/.test(dragSrc) &&
    /target\?\.click\(\);/.test(dragSrc) &&
    !/router\.push|location\.(href|assign)/.test(dragSrc)
  );
}

// Owner's screen recording, 2026-11-03: tap and hold are the same capsule, at the tab under the finger, and it grows.
function likeTheRecording(dragSrc: string, css: string): boolean {
  return (
    /const t = nearest\(e\.clientX\);\s*if \(t\) nav\.style\.setProperty\("--x"/.test(dragSrc) &&
    /markUnder\(nearest\(e\.clientX\)\);/.test(dragSrc) &&
    /\.frenz-nav-pressing \.frenz-nav-lens \{\s*transform: translateX\(var\(--x,/.test(css) &&
    /\.frenz-nav-pressing \.frenz-nav-lens,\s*\.frenz-nav-lens\[data-squish\] \{/.test(css) &&
    /\.liquid-glass-bar\.frenz-nav-pressing > a\[data-under\] \{\s*scale: 1\.15;/.test(css) &&
    /\.liquid-glass-bar \.frenz-press-icon:active,\s*\.liquid-glass-circle \.frenz-press-icon:active \{\s*transform: none;/.test(css)
  );
}
const css = readFileSync("app/globals.css", "utf8");

describe("the glass nav's press & drag", () => {
  it("behaves like the owner's recording: same capsule on tap and hold, at the finger, icon growing", () => {
    expect(likeTheRecording(drag, css)).toBe(true);
    expect(likeTheRecording(drag.replace("markUnder(nearest(e.clientX));", ""), css)).toBe(false);
    expect(likeTheRecording(drag, css.replace("transform: translateX(var(--x, calc(var(--i, 0) * (100% + 2px)))) scale(1.3, 1.38);", "transform: translateX(calc(var(--i, 0) * (100% + 2px))) scale(1.3, 1.38);"))).toBe(false);
    expect(likeTheRecording(drag, css.replace(".liquid-glass-bar .frenz-press-icon:active,", ".x-off,"))).toBe(false);
  });

  it("never weighs on a cold entry and never gets in a tap's way", () => {
    expect(safe(nav, drag)).toBe(true);
  });

  it("has teeth", () => {
    expect(safe('import { attachNavDrag } from "@/features/app-shell/nav-drag";\n' + nav, drag)).toBe(false);
    expect(safe(nav.replace('document.readyState === "complete"', "true"), drag)).toBe(false);
    expect(safe(nav, drag.replace("if (!dragged) return;", ""))).toBe(false);
    expect(safe(nav, drag.replace("target?.click();", "router.push(target.href);"))).toBe(false);
    expect(safe(nav, drag.replace("if (Math.abs(e.clientX - startX) < SLOP) return;", ""))).toBe(false);
  });
});
