import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
  Owner, 2026-11-29: "navigations are not fast anymore, and loads forever". After every deploy this route dropped EVERY
  cached page (revalidatePath("/", "layout")), so the first visit to each page waited for a fresh build — on a day of
  many deploys, most navigations. It now rebuilds only the two pages it exists for.
*/
const src = readFileSync("app/api/cron/refresh-static/route.ts", "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");

describe("the post-deploy refresh rebuilds the landing and /downloads only", () => {
  it("those two paths, never the whole layout", () => {
    expect(src).toContain('const REFRESHED = ["/", "/downloads"] as const;');
    expect(src).toContain("for (const path of REFRESHED) revalidatePath(path);");
    expect(src).not.toMatch(/revalidatePath\([^)]*"layout"/);
    // teeth
    expect(`${src} revalidatePath("/", "layout");`).toMatch(/revalidatePath\([^)]*"layout"/);
  });

  it("the hero edits theme-color in place, never swapping the page's own tags", () => {
    const rot = readFileSync("features/downloads/hero-rotation.ts", "utf8");
    expect(rot).not.toContain("replaceWith");
    expect(rot).toContain("if (m.content !== colour) m.content = colour;");
  });
});
