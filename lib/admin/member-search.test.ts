import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { memberSearchPattern } from "./people";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

/** Owner, 2026-12-02: "make admin able to search users by name or email in the signed-in users section, so I can find a user among many". */
describe("admin member search", () => {
  it("a safe pattern: at least 2 characters, and nothing that could break the filter (teeth)", () => {
    expect(memberSearchPattern("ada")).toBe("%ada%");
    expect(memberSearchPattern("  Ada Lovelace ")).toBe("%Ada Lovelace%");
    expect(memberSearchPattern("a")).toBeNull();
    expect(memberSearchPattern("")).toBeNull();
    // an or() injection attempt loses its separators and wildcards
    expect(memberSearchPattern("x,is_admin.eq.true")).toBe("%x is_admin.eq.true%");
    expect(memberSearchPattern("a)(b*%")).toBe("%a b%");
  });

  it("searches name, @handle and email across every account, admin-only, and the section uses it", () => {
    const lib = read("lib/admin/people.ts");
    expect(lib).toContain(".or(`handle.ilike.${pattern},display_name.ilike.${pattern},email.ilike.${pattern}`)");
    const route = read("app/api/admin/people/route.ts");
    expect(route.indexOf('if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });')).toBeLessThan(route.indexOf("searchMembers(search)"));
    const ui = read("features/admin/signed-in-users.tsx");
    expect(ui).toContain("/api/admin/people?search=${encodeURIComponent(q)}");
    // one request per pause, never per keystroke
    expect(ui).toMatch(/window\.setTimeout\(\(\) => \{\s*setSearching\(true\);/);
    // the roster filters by the same three fields at once
    expect(ui).toContain("[u.displayName, u.handle, u.email].some((x) => x?.toLowerCase().includes(needle))");
  });
});
