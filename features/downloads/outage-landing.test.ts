import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const src = (p: string) => readFileSync(p, "utf8");

/** every per-visit server read that would put Supabase back in front of the /downloads document */
function serverAuthReads(code: string): string[] {
  const hits: string[] = [];
  if (/\bgetUserBounded\b/.test(code)) hits.push("getUserBounded");
  if (/\.auth\.getUser\(/.test(code)) hits.push("auth.getUser");
  if (/\bgetHomeProfile\b/.test(code)) hits.push("getHomeProfile");
  if (/\bcreateClient\(/.test(code)) hits.push("createClient");
  if (/\b(cookies|headers)\(\)/.test(code)) hits.push("cookies()");
  return hits;
}

/*
  Owner, 2026-11-02, the paused Supabase project: a signed-in member's "/" went to /downloads, whose getUser() couldn't
  reach Supabase and sent them to a /login that couldn't load either — while the landing itself needs no database at all.
*/
describe("Supabase unreachable → a member gets the landing, not a login loop", () => {
  /*
    2026-11-02, later the same day (owner: "make /downloads lighter so members keep the speed"): /downloads is static now,
    so there is no server read left to time out — an unreachable Supabase leaves the member on the page itself.
  */
  it("/downloads makes no Supabase read of its own: static, no sign-in check, no profile read", () => {
    const s = src("app/(app)/downloads/page.tsx");
    expect(s).toContain('export const dynamic = "force-static"');
    expect(serverAuthReads(s)).toEqual([]);
    expect(s).toContain("<WelcomeGuard />");
  });

  it("teeth: each way back to a per-visit server read is caught", () => {
    expect(serverAuthReads('const auth = await getUserBounded(supabase, 2500);')).toEqual(["getUserBounded"]);
    expect(serverAuthReads("const { data } = await supabase.auth.getUser();")).toEqual(["auth.getUser"]);
    expect(serverAuthReads("const profile = await getHomeProfile(user.id);")).toEqual(["getHomeProfile"]);
    expect(serverAuthReads('const supabase = await createClient();')).toEqual(["createClient"]);
    expect(serverAuthReads('const jar = await cookies();')).toEqual(["cookies()"]);
  });

  it("a REJECTED session on /downloads becomes a guest on the landing, its dead cookies cleared — never /login (owner, 2026-11-05)", () => {
    const s = src("middleware.ts");
    const at = s.indexOf('if (!user && sessionRejected && pathname === "/downloads")');
    expect(at, "the middleware's /downloads dead-session rule is gone").toBeGreaterThan(-1);
    const rule = s.slice(at, at + 200);
    expect(rule).toContain('NextResponse.redirect(new URL("/", request.url))');
    expect(rule).toContain("clearDeadSession(");
    expect(rule).not.toContain('"/login"');
    // only a 4xx from the auth server is a verdict — a network blip must not clear a member's cookies
    expect(s).toContain("sessionRejected = !user && status >= 400 && status < 500;");
    // and the same dead cookie on the landing itself is cleared, so the landing's script has nothing left to follow
    expect(s).toContain("if (!user && isLandingRedirect) return clearDeadSession(response);");
    // after the getUser() whose catch passes an unreachable Supabase through — so an outage never reaches this rule
    expect(at).toBeGreaterThan(s.indexOf("supabase.auth.getUser()"));
  });

  it("the /welcome check fails open: only a profile read that answered with no handle sends a member there", () => {
    expect(src("app/api/me/route.ts")).toContain("needsHandle = !error && !data?.handle;");
    const guard = src("features/downloads/welcome-guard.tsx");
    expect(guard).toContain('if (ready && needsHandle) router.replace("/welcome")');
    expect(src("features/auth/use-entitlements.ts")).toContain("needsHandle: d?.needsHandle === true");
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
