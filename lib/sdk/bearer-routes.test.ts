import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Every route the SDK calls must accept the app's Bearer token, not only the website's cookie. A route that reads
 * the cookie alone answers "Sign in required." to a signed-in phone (owner 2026-12-19: following from the app).
 */
const COOKIE_ONLY = (src: string) =>
  /await createClient\(\)/.test(src) && /auth\.getUser\(\)/.test(src) && !/getRequestSupabase|getRequestUser|getSessionUser|advertiserRoute|authenticate|bearer/i.test(src);

function routeFile(path: string): string | null {
  let dir = "app";
  for (const seg of path.split("/").filter(Boolean)) {
    const kids = existsSync(dir) ? readdirSync(dir) : [];
    const next = seg !== "[x]" && kids.includes(seg) ? seg : kids.find((k) => /^\[[^.].*\]$/.test(k));
    if (!next) return null;
    dir = join(dir, next);
  }
  const f = join(dir, "route.ts");
  return existsSync(f) ? f : null;
}

const sdkPaths = () => {
  const src = readFileSync("lib/sdk/client.ts", "utf8");
  return [...new Set([...src.matchAll(/[`"](\/api\/[^`"?$]+(?:\$\{[^}]+\}[^`"?$]*)*)[`"?]/g)].map((m) => (m[1] ?? "").replace(/\$\{[^}]+\}/g, "[x]")))];
};

describe("routes the app calls take its sign-in", () => {
  it("none reads the cookie alone", () => {
    const bad = sdkPaths().flatMap((p) => {
      const f = routeFile(p);
      return f && COOKIE_ONLY(readFileSync(f, "utf8")) ? [`${p} (${f})`] : [];
    });
    expect(bad).toEqual([]);
  });
  it("finds the SDK's routes (or the check above proves nothing)", () => {
    const paths = sdkPaths();
    expect(paths.length).toBeGreaterThan(100);
    expect(paths.filter((p) => routeFile(p)).length / paths.length).toBeGreaterThan(0.95);
    expect(routeFile("/api/follow/[x]")).toBe(join("app", "api", "follow", "[id]", "route.ts"));
  });
  it("the check has teeth", () => {
    expect(COOKIE_ONLY('const supabase = await createClient(); const { data } = await supabase.auth.getUser();')).toBe(true);
    expect(COOKIE_ONLY("const { user } = await getRequestSupabase(request);")).toBe(false);
  });
});
