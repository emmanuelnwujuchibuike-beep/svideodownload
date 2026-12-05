import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
  Every page in the (marketing) group declares how it renders (2026-12-05).

  The group's layout reads the feed for the reel warm-up, through the Redis cache — a no-store fetch. On a page that is
  only `revalidate`, Next.js treats that fetch as dynamic during an ISR regeneration and aborts it ("Page changed from
  static to dynamic at runtime"), so the page serves one old copy for good. That is how /ai lost its hero videos in
  production. `force-static` (or an explicit `force-dynamic`) is what keeps a regeneration from dying on it.
*/

const DECLARES = /export const dynamic\s*=\s*"(force-static|force-dynamic|error)"/;

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return pages(p);
    return name === "page.tsx" ? [p] : [];
  });
}

describe("(marketing) pages survive an ISR regeneration", () => {
  it("every page declares force-static (or force-dynamic)", () => {
    const missing = pages("app/(marketing)").filter((f) => !DECLARES.test(readFileSync(f, "utf8")));
    expect(missing).toEqual([]);
  });

  it("the Frenz AI page — the one that lost its hero — is force-static", () => {
    expect(readFileSync("app/(marketing)/ai/page.tsx", "utf8")).toMatch(/export const dynamic = "force-static"/);
  });

  it("teeth: a page with only `revalidate` is caught", () => {
    expect(DECLARES.test("export const revalidate = 86400;")).toBe(false);
    expect(DECLARES.test('export const dynamic = "force-static";')).toBe(true);
  });
});
