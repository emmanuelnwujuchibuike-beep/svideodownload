import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * 2026-11-05: views were not recorded because the live post_views table has no country/city (0297 unapplied). The
 * retry must catch the code PostgREST ACTUALLY returns for an unknown column on insert — PGRST204, seen live — not only
 * Postgres's 42703 (the first fix checked only 42703 and never fired).
 */
describe("a view is recorded even when the geo columns are missing", () => {
  it("retries without geo on PGRST204 and on 42703", () => {
    const s = readFileSync(join(process.cwd(), "lib/social/posts.ts"), "utf8");
    expect(s).toContain('if (error && (code === "PGRST204" || code === "42703") && (geo?.country || geo?.city)) {');
    expect(s).toContain('await db.from("post_views").insert(base);');
  });
});
