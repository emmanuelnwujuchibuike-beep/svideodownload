import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { buildCountryWeeks, countryShares, shareRows } from "./member-countries";

// Owner, 2026-11-28: "where signed in users are from by country, showing percentage of the highest to lowest, and show
// the period of which country has the highest — in 7 days users may come from Nigeria and the next 7 days … Ghana".
describe("members by country", () => {
  it("shares run highest to lowest, add up to 100, and a missing country is Unknown — never guessed", () => {
    const s = countryShares([{ country: "ng" }, { country: "NG" }, { country: "NG" }, { country: "GH" }, { country: null }]);
    // NG 3, then the two ties in code order ("??" sorts before "GH")
    expect(s.map((r) => r.country)).toEqual(["NG", "??", "GH"]);
    expect(s[0]).toEqual({ country: "NG", members: 3, pct: 60 });
    expect(s.reduce((t, r) => t + r.pct, 0)).toBeCloseTo(100, 0);
    expect(shareRows(new Map())).toEqual([]);
  });

  it("week by week: the leader of each period, empty weeks kept, newest first", () => {
    const now = Date.parse("2026-11-28T12:00:00Z");
    const weeks = buildCountryWeeks(
      [
        { weeks_ago: 0, country: "gh", members: 7 },
        { weeks_ago: 0, country: "NG", members: 3 },
        { weeks_ago: 1, country: "NG", members: "9" },
        { weeks_ago: 1, country: "GH", members: 1 },
        { weeks_ago: 9, country: "US", members: 50 }, // outside the asked range — dropped
      ],
      3,
      now,
    );
    expect(weeks).toHaveLength(3);
    expect(weeks[0]!.countries[0]).toEqual({ country: "GH", members: 7, pct: 70 });
    expect(weeks[1]!.countries[0]).toEqual({ country: "NG", members: 9, pct: 90 });
    expect(weeks[2]!.countries).toEqual([]);
    expect(weeks[2]!.total).toBe(0);
    expect(weeks[0]!.to).toBe(new Date(now).toISOString());
    expect(weeks[0]!.from).toBe(new Date(now - 7 * 86_400_000).toISOString());
    // teeth: the lead DID change hands between the two weeks
    expect(weeks[0]!.countries[0]!.country).not.toBe(weeks[1]!.countries[0]!.country);
  });

  it("the database does the counting, in one dollar-quoted block, readable only by the service role", () => {
    const sql = readFileSync("supabase/migrations/0330_admin_member_countries.sql", "utf8");
    const body = sql.replace(/^--.*$/gm, "").trim();
    // one statement: everything lives inside the DO block (plain DDL after a function body has been skipped, 0130)
    expect(body.startsWith("do $mig$")).toBe(true);
    expect(body.endsWith("$mig$;")).toBe(true);
    expect(sql).toContain("count(distinct e.user_id) as members");
    expect(sql).toContain("and e.is_bot = false");
    expect(sql).toContain("execute 'revoke all on function public.admin_member_countries(integer) from public, anon, authenticated';");
    expect(sql).toContain("execute 'grant execute on function public.admin_member_countries(integer) to service_role';");
  });

  it("the panel reads the weeks once when it opens — not on the roster's poll", () => {
    const ui = readFileSync("features/admin/member-countries.tsx", "utf8");
    expect(ui).toContain("adminJson<{ weeks: CountryWeek[] | null }>(`/api/admin/people?countries=${WEEKS}`)");
    expect(ui).not.toContain("useAdminLive");
    expect(readFileSync("features/admin/signed-in-users.tsx", "utf8")).toContain("<MemberCountries users={allUsers}");
    const route = readFileSync("app/api/admin/people/route.ts", "utf8");
    expect(route.indexOf("const countries = params.get(\"countries\");")).toBeLessThan(route.indexOf("if (user) {"));
    expect(readFileSync("lib/admin/people.ts", "utf8")).toContain('.rpc("admin_member_countries", { p_weeks: weeks })');
  });
});
