import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { formatDuration, pagesOf, sessionsOf, type RollupEvent } from "./person-rollup";
import { personRefFrom } from "./person-ref";

/*
  Owner, 2026-11-27: the admin member sheet "doesn't show near enough details … device IP for banning just like how
  the app ratings banning does, time spent on the app before going off, interaction of each page, all device ID and
  IP, and location, network and all device details, and live activity should also have same details and banning for
  all users including anonymous users."
*/
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const ev = (type: string, at: string, session = "s1", path: string | null = "/", props: Record<string, unknown> | null = null): RollupEvent => ({
  event_type: type,
  received_at: `2026-11-27T10:${at}Z`,
  session_id: session,
  path,
  properties: props,
});

describe("time spent before going off", () => {
  it("a visit is first event → last event PLUS the last page's dwell on the way out", () => {
    const [s] = sessionsOf([ev("page_view", "00:00"), ev("download_requested", "01:00"), ev("page_exit", "02:00", "s1", "/", { dwellMs: 30_000 })]);
    expect(s!.durationMs).toBe(120_000 + 30_000);
    expect(s!.exact).toBe(true);
  });
  it("a one-page visit is NOT zero seconds — its exit dwell is the whole visit", () => {
    const [s] = sessionsOf([ev("page_view", "00:00"), ev("page_exit", "00:00", "s1", "/", { dwellMs: 45_000 })]);
    expect(s!.durationMs).toBe(45_000);
  });
  it("teeth: no exit received → measured to the last event and flagged as 'at least'", () => {
    const [s] = sessionsOf([ev("page_view", "00:00"), ev("page_view", "05:00", "s1", "/b")]);
    expect(s!.durationMs).toBe(300_000);
    expect(s!.exact).toBe(false);
    expect(s!.paths).toEqual(["/", "/b"]);
  });
  it("visits are separate and newest first; order of arrival does not matter", () => {
    const out = sessionsOf([ev("page_view", "30:00", "late"), ev("page_view", "00:00", "early"), ev("page_view", "31:00", "late")]);
    expect(out.map((s) => s.sessionId)).toEqual(["late", "early"]);
    expect(out[0]!.pageViews).toBe(2);
  });
});

describe("interaction of each page", () => {
  it("views, visible time and other events, per page — the most time first", () => {
    const pages = pagesOf([
      ev("page_view", "00:00", "s1", "/a"),
      ev("download_requested", "00:10", "s1", "/a"),
      ev("ad_click", "00:20", "s1", "/a"),
      ev("page_exit", "00:30", "s1", "/a", { dwellMs: 10_000 }),
      ev("page_view", "01:00", "s1", "/b"),
      ev("page_exit", "03:00", "s1", "/b", { dwellMs: 120_000 }),
    ]);
    expect(pages.map((p) => p.path)).toEqual(["/b", "/a"]);
    expect(pages[1]).toMatchObject({ views: 1, timeMs: 10_000, interactions: 2 });
    // teeth: page markers are never counted as interactions
    expect(pages[0]).toMatchObject({ views: 1, timeMs: 120_000, interactions: 0 });
  });
  it("durations read as people say them, never 0s", () => {
    expect(formatDuration(0)).toBe("1s");
    expect(formatDuration(80_000)).toBe("1m 20s");
    expect(formatDuration(3_840_000)).toBe("1h 4m");
  });
});

describe("who can be looked up — never a free string into a query", () => {
  it("a member by uuid, an anonymous visitor by its visitor id", () => {
    expect(personRefFrom({ user: "0F8FAD5B-D9CB-469F-A165-70867728950E" })).toEqual({ kind: "user", id: "0f8fad5b-d9cb-469f-a165-70867728950e" });
    expect(personRefFrom({ visitor: "7c9e6679-7425-40de-944b-e07fc1f90ae7" })).toEqual({ kind: "visitor", id: "7c9e6679-7425-40de-944b-e07fc1f90ae7" });
  });
  it("teeth: anything else is refused", () => {
    expect(personRefFrom({ user: "x),or(1.eq.1" })).toBeNull();
    expect(personRefFrom({ visitor: "a,b" })).toBeNull();
    expect(personRefFrom({})).toBeNull();
  });
});

describe("capture: every device and IP, written by the function every analytics batch already calls (0329)", () => {
  const sql = src("supabase/migrations/0329_visitor_devices.sql");
  it("the address and browser come from the REQUEST, never the payload", () => {
    expect(sql).toContain("current_setting('request.headers', true)");
    expect(sql).toContain("v_headers->>'cf-connecting-ip'");
    expect(sql).toContain("v_ua := left(v_headers->>'user-agent', 512);");
    expect(sql).not.toMatch(/v_ctx->>'ip'/);
  });
  it("a failed device write never loses the events — it runs in its own block AFTER the insert", () => {
    expect(sql.indexOf("insert into public.visitor_devices")).toBeGreaterThan(sql.indexOf("get diagnostics v_count = row_count;"));
    expect(sql).toContain("raise warning 'track_events device upsert failed");
  });
  it("server-only, the table first, the function last, and no ';' inside a quoted string", () => {
    expect(sql).toContain("alter table public.visitor_devices enable row level security;");
    expect(sql.indexOf("create table if not exists public.visitor_devices")).toBeLessThan(sql.indexOf("$track_events$"));
    expect(sql.lastIndexOf("alter table")).toBeLessThan(sql.indexOf("create or replace function"));
    for (const m of sql.matchAll(/'([^']*)'/g)) expect(m[1], m[0]).not.toContain(";");
  });
  it("the browser attaches its device once per batch, computed once per SESSION (not every page)", () => {
    const client = src("lib/analytics/client.ts");
    expect(client).toContain("if (device && eventRows[0]) eventRows[0].device_ctx = device;");
    const dc = src("lib/analytics/device-context.ts");
    expect(dc).toContain('const KEY = "frenz:devctx:v1";');
    expect(dc).toContain("sessionStorage.setItem(KEY, JSON.stringify(stable));");
    expect(dc).toContain('await import("@/lib/security/device-signals")');
  });
});

describe("banning anyone, the way the rating ban works", () => {
  const bans = src("lib/security/person-bans.ts");
  it("into app_bans, checked by the same fetch check, stamped with the person so it lifts as one", () => {
    expect(bans).toContain('db.from("app_bans").insert(');
    expect(bans).toContain("forgetBans();");
    expect(bans).toContain('.eq("subject", subjectOf(ref))');
  });
  it("teeth: never a network address on its own — a row needs a device id, a fingerprint, or the address WITH the browser", () => {
    expect(bans).toContain("(!d.deviceId && !d.fingerprint && !(d.ip && d.userAgent))) continue;");
  });
  it("an administrator — or yourself — cannot be banned from here, and a member's account is suspended through moderation", () => {
    expect(bans).toContain("That is an administrator account");
    expect(src("app/api/admin/person/ban/route.ts")).toContain("You can't ban yourself.");
    expect(bans).toContain('moderate("user", userId, "suspend"');
  });
  it("every route is admin-gated", () => {
    for (const f of ["app/api/admin/person/route.ts", "app/api/admin/person/ban/route.ts", "app/api/admin/visitors/route.ts"]) {
      expect(src(f), f).toContain("const admin = await getAdminUser();");
      expect(src(f), f).toContain('if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });');
    }
  });
});

describe("where the admin sees it", () => {
  it("Signed-in members and Live activity -> Visitors open the same person sheet, code-split", () => {
    expect(src("features/admin/signed-in-users.tsx")).toContain('import("./person-detail")');
    expect(src("features/admin/live-visitors.tsx")).toContain('import("./person-detail")');
    expect(src("features/admin/activity-detail.tsx")).toContain('import("./person-detail")');
    expect(src("app/admin/page.tsx")).toContain("content: <LiveVisitorsLazy />,");
  });
  it("the sheet has the tabs the owner asked for and the ban", () => {
    const d = src("features/admin/person-detail.tsx");
    for (const t of ['"Devices & IP"', '"Visits"', '"Pages"', '"Overview"', '"Activity"']) expect(d).toContain(t);
    expect(d).toContain('fetch("/api/admin/person/ban"');
  });
  it("Visitors polls on the shared scheduler only — never a timer of its own", () => {
    const v = src("features/admin/live-visitors.tsx");
    expect(v).toContain('tier: "stats"');
    expect(v).not.toMatch(/setInterval|setTimeout/);
  });
});

/*
  Owner, 2026-11-29 (a screenshot of a visit shown as "/downloads → /welcome → /home → /downloads"): "it should be listing
  pages visited not with arrows. It should list and show time spent."
*/
describe("each visit lists its pages, with the time spent on each", () => {
  it("the exit's visible time when it arrived, else the time to the next page, else to the last action", () => {
    const [s] = sessionsOf([
      ev("page_view", "00:00", "s1", "/downloads"),
      ev("page_exit", "00:40", "s1", "/downloads", { dwellMs: 38_000 }),
      ev("page_view", "00:41", "s1", "/welcome"),
      ev("page_view", "01:30", "s1", "/home"),
      ev("download_requested", "01:50", "s1", "/home"),
      ev("download_requested", "02:10", "s1", "/home"),
    ]);
    expect(s!.pages.map((p) => [p.path, p.timeMs, p.source, p.actions])).toEqual([
      ["/downloads", 38_000, "exit", 0],
      ["/welcome", 49_000, "next", 0],
      ["/home", 40_000, "lastEvent", 2],
    ]);
  });

  it("an exit that lands just after the next page's view still belongs to the page it left", () => {
    const [s] = sessionsOf([
      ev("page_view", "00:00", "s1", "/a"),
      ev("page_view", "00:20", "s1", "/b"),
      ev("page_exit", "00:20", "s1", "/a", { dwellMs: 19_000 }),
      ev("page_exit", "00:50", "s1", "/b", { dwellMs: 29_000 }),
    ]);
    expect(s!.pages.map((p) => [p.path, p.timeMs, p.source])).toEqual([
      ["/a", 19_000, "exit"],
      ["/b", 29_000, "exit"],
    ]);
  });

  it("teeth: a visit with one page and nothing after it shows no made-up time", () => {
    const [s] = sessionsOf([ev("page_view", "00:00", "s1", "/x")]);
    expect(s!.pages).toEqual([{ path: "/x", at: "2026-11-27T10:00:00Z", timeMs: null, source: null, actions: 0 }]);
    // and the screen lists them, no arrow chain
    const sheet = src("features/admin/person-detail.tsx");
    expect(sheet).not.toContain('join(" → ")');
    expect(sheet).toContain("s.pages.map(");
  });
});
