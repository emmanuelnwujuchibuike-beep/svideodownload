import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// Owner, 2026-11-28 (screenshot of Admin → Signed-in members): the admin could not see members' emails there.
describe("signed-in members show their email to the admin", () => {
  it("the roster reads the profile email and the row shows it", () => {
    const people = readFileSync("lib/admin/people.ts", "utf8");
    expect(people).toContain('.select("id,handle,display_name,email,avatar_url,is_admin,role,is_suspended,is_hidden")');
    expect(people).toContain("email: p?.email ?? null,");
    expect(readFileSync("features/admin/signed-in-users.tsx", "utf8")).toContain("{u.email ? <p");
    // admin-only: the route that serves the roster is behind the admin guard
    expect(readFileSync("app/api/admin/people/route.ts", "utf8")).toContain('if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });');
  });
});
