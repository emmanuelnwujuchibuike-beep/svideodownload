import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

/** 0323 — an old @handle redirects to the account's current profile (owner, 2026-11-05). */
describe("old usernames keep working", () => {
  it("the table is service-role only, with no ';' inside a string literal (the runner splits on it)", () => {
    const sql = src("supabase/migrations/0323_handle_history.sql");
    expect(sql).toContain("create table if not exists public.handle_history");
    expect(sql).toContain("alter table public.handle_history enable row level security;");
    expect(sql).toContain("revoke all on table public.handle_history from anon, authenticated;");
    for (const lit of sql.match(/'[^']*'/g) ?? []) expect(lit).not.toContain(";");
  });

  it("a rename records the handle given up — read BEFORE the update, written only after it succeeded", () => {
    const route = src("app/api/profile/route.ts");
    const read = route.indexOf("const previousHandle =");
    const update = route.indexOf('await supabase.from("profiles").update(update)');
    const write = route.indexOf("await rememberOldHandle(previousHandle, user.id)");
    expect(read).toBeGreaterThan(-1);
    expect(read).toBeLessThan(update);
    expect(write).toBeGreaterThan(update);
  });

  it("the profile page redirects ONLY after no live profile has the handle", () => {
    const page = src("app/u/[handle]/page.tsx");
    const miss = page.indexOf("if (!profile) {");
    const redirect = page.indexOf("if (renamed) redirect(profilePath(renamed));");
    expect(miss).toBeGreaterThan(-1);
    expect(redirect).toBeGreaterThan(miss);
    expect(page.indexOf("const profile = await getPublicProfile(handle, me);")).toBeLessThan(miss);
  });
});
