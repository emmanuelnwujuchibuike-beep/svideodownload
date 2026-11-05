import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Owner, 2026-11-05 (screenshot after "all the previous fixes"): the chat header under the clock with no keyboard up.
 * The thread covers the screen, so ANY page or visual-viewport scroll while nothing is typed and no finger is down is
 * undone by the same settle — not only on entry, focus-out, resume and touch-end.
 */
describe("the chat thread never stays shifted under the clock", () => {
  const s = readFileSync(join(process.cwd(), "lib/pwa/use-visual-viewport.ts"), "utf8");

  it("settles on a page scroll and on a visual-viewport scroll, and removes both listeners", () => {
    expect(s).toContain('window.addEventListener("scroll", onWindowScroll, { passive: true });');
    expect(s).toContain('vv.addEventListener("scroll", onWindowScroll);');
    expect(s).toContain('window.removeEventListener("scroll", onWindowScroll);');
    expect(s).toContain('vv.removeEventListener("scroll", onWindowScroll);');
    expect(s).toContain("if (window.scrollY !== 0 || vv.offsetTop > 1) requestAnimationFrame(settle);");
  });

  it("settle still never fights a typing member or a finger on the glass", () => {
    const settle = s.slice(s.indexOf("const settle = () => {"), s.indexOf("const timers"));
    expect(settle).toContain("if (desktop.matches || touching || isEditing()) return;");
  });
});
