import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
  Owner, 2026-11-01: "after landing the bottom NAV still shows the landing bottom NAV before signing in and loading".
  A member sees the member tabs from the first frame, at no cost to the first paint: the pre-paint script marks
  html.frenz-member from the sign-in cookie (no request), both tab sets are in the DOM until the member check answers,
  and two CSS rules pick one.
*/
const boot = readFileSync("features/app-shell/boot-splash.tsx", "utf8");
const nav = readFileSync("features/app-shell/mobile-nav.tsx", "utf8");
const css = readFileSync("app/globals.css", "utf8");

function memberFirstFrame(b: string, n: string, c: string): boolean {
  return (
    /document\.documentElement\.classList\.add\('frenz-member'\)/.test(b) &&
    /sb-\[\^=\]\*-auth-token\/\.test\(document\.cookie\)/.test(b) &&
    n.includes('const memberSet: "member" | "guest" | "both" = handle ? "member" : ready ? "guest" : "both";') &&
    n.includes('document.documentElement.classList.toggle("frenz-member", !!handle)') &&
    n.includes('only === "member" && "frenz-only-member"') &&
    /html\.frenz-member \.frenz-only-guest,\s*html:not\(\.frenz-member\) \.frenz-only-member \{\s*display: none;/.test(c)
  );
}

describe("a member sees the member tabs from the first frame", () => {
  it("pre-paint mark + both sets while pending + CSS that picks one", () => {
    expect(memberFirstFrame(boot, nav, css)).toBe(true);
  });
  it("teeth: no pre-paint mark, no pending state, or no CSS each fail", () => {
    expect(memberFirstFrame(boot.replace("classList.add('frenz-member')", "classList.add('x')"), nav, css)).toBe(false);
    expect(memberFirstFrame(boot, nav.replace('ready ? "guest" : "both"', '"guest"'), css)).toBe(false);
    expect(memberFirstFrame(boot, nav, css.replace("html.frenz-member .frenz-only-guest,", "html .x,"))).toBe(false);
  });
});
