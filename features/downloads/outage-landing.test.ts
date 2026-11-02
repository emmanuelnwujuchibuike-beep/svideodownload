import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const src = (p: string) => readFileSync(p, "utf8");

/*
  Owner, 2026-11-02, the paused Supabase project: a signed-in member's "/" went to /downloads, whose getUser() couldn't
  reach Supabase and sent them to a /login that couldn't load either — while the landing itself needs no database at all.
*/
describe("Supabase unreachable → a member gets the landing, not a login loop", () => {
  it("/downloads tells 'unreachable' from 'signed out' and sends the first to /?guest=1", () => {
    const s = src("app/(app)/downloads/page.tsx");
    expect(s).toMatch(/getUserBounded\(supabase, \d+\)/);
    expect(s).toContain('if (auth.kind === "timeout") redirect("/?guest=1")');
    expect(s).toContain('if (auth.kind === "signed-out") redirect("/login?next=/downloads")');
    expect(s).not.toMatch(/if \(!user\) redirect\("\/login/);
  });

  it("the middleware does not send /?guest=1 back to /downloads", () => {
    const s = src("middleware.ts");
    const rule = s.slice(s.indexOf("const isLandingRedirect"), s.indexOf("const toHome"));
    expect(rule).toContain('!request.nextUrl.searchParams.has("guest")');
  });

  it("nor does the landing's own first-line script (the service worker can answer / without the middleware)", () => {
    const s = src("app/(marketing)/page.tsx");
    const m = s.match(/!\/\[\?&\]\(([a-z|]+)\)=\/\.test\(location\.search\)\)location\.replace\("\/downloads"\)/);
    expect(m, "the landing's redirect script changed shape — re-check the ?guest= exception").not.toBeNull();
    const re = new RegExp(`[?&](${m![1]})=`);
    expect(re.test("?guest=1")).toBe(true);
    expect(re.test("?url=https://x.com/a")).toBe(true);
    expect(re.test("")).toBe(false);
  });
});
