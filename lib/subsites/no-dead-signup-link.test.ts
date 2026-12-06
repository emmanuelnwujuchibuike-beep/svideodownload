import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
  Owner, 2026-12-05: "Create your account button is opening page not found." me. and download. linked to
  frenzsave.com/signup, which has never existed — the app signs people in and creates accounts on ONE page,
  /login (the app's own links say /login?signup=1). A crawl of all six subdomains (425 pages, 571 links) found no other
  broken link. This keeps the dead address from coming back.
*/

const ROOTS = ["lib/ads-site", "lib/ai-site", "lib/wallpapers-site", "lib/social-site", "lib/exclusive-site", "lib/download-site", "lib/subsites", "features/subsite", "features/ads-site", "features/ai-site", "features/wallpapers-site", "features/social-site", "features/exclusive-site", "features/download-site"];
const DEAD = /frenzsave\.com\/(signup|register|sign-up)\b|MAIN_SITE_URL\}\/(signup|register|sign-up)\b/;

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f) ? [p] : [];
  });
}

describe("no subdomain links to a sign-up page that does not exist", () => {
  it("every 'create your account' goes to /login", () => {
    const hits = ROOTS.flatMap(files).filter((f) => DEAD.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
    expect(existsSync("app/signup")).toBe(false); // if a real /signup page is ever added, this test should be revisited
    expect(readFileSync("lib/social-site/site.ts", "utf8")).toContain("join: `${MAIN_SITE_URL}/login?signup=1`,");
  });

  it("teeth: the pattern catches the old link", () => {
    expect(DEAD.test("  join: `${MAIN_SITE_URL}/signup`,")).toBe(true);
    expect(DEAD.test('href="https://frenzsave.com/signup"')).toBe(true);
  });
});
