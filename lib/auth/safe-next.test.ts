import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { safeNext } from "./safe-next";

describe("safeNext — no open redirect after sign-in", () => {
  it("keeps a same-site path, with its query and hash", () => {
    expect(safeNext("/u/ada?tab=sub")).toBe("/u/ada?tab=sub");
    expect(safeNext("/members#top")).toBe("/members#top");
    expect(safeNext("/rewards")).toBe("/rewards");
  });

  it("refuses every shape that leaves the site", () => {
    for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "@evil.com", "evil.com", "javascript:alert(1)", "/\u0000x", " //evil.com", "/%0d%0aSet-Cookie:x", "\\\\evil.com"]) {
      const out = safeNext(bad, "/home");
      expect(out.startsWith("/") && !out.startsWith("//"), bad).toBe(true);
      expect(new URL(out, "https://frenzsave.com").host, bad).toBe("frenzsave.com");
    }
    expect(safeNext("@evil.com")).toBe("/me");
    expect(safeNext("//evil.com")).toBe("/me");
    expect(safeNext(undefined, "/account")).toBe("/account");
    expect(safeNext("/" + "a".repeat(600))).toBe("/me");
  });

  it("every consumer of ?next= goes through it", () => {
    const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
    for (const f of ["app/login/page.tsx", "app/login/mfa-challenge/page.tsx", "app/auth/callback/route.ts", "features/auth/auth-panel.tsx"]) {
      // owner 12-01: through afterSignIn, which IS safeNext plus "never the feed" (pinned on the next line)
      expect(src(f), f).toContain("afterSignIn(");
    }
    expect(src("lib/auth/safe-next.ts")).toContain('const dest = safeNext(raw, "/me");');
  });
});

describe("afterSignIn — where every sign-in lands (owner 2026-12-01)", () => {
  it("nothing asked for, or the feed / landing / downloads → the member's own profile", async () => {
    const { afterSignIn } = await import("./safe-next");
    for (const n of [undefined, null, "", "/home", "/home?x=1", "/", "/feed", "/downloads", "/login", "/welcome", "//evil.com", "https://evil.com"]) expect(afterSignIn(n), String(n)).toBe("/me");
  });
  it("a sign-in asked for to finish a TASK goes back to it", async () => {
    const { afterSignIn } = await import("./safe-next");
    expect(afterSignIn("/pricing?trial=1")).toBe("/pricing?trial=1");
    expect(afterSignIn("/account/plan")).toBe("/account/plan");
    expect(afterSignIn("/messages")).toBe("/messages");
  });
  it("every sign-in finish uses it — the form, Google / email links, MFA, the login page; no sign-in link names the feed", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (p: string) => readFileSync(p, "utf8");
    expect(read("features/auth/auth-panel.tsx")).toContain("const next = afterSignIn(nextRaw);");
    expect(read("app/auth/callback/route.ts")).toContain('const next = afterSignIn(searchParams.get("next"));');
    expect(read("app/login/mfa-challenge/page.tsx")).toContain("const dest = afterSignIn(next);");
    expect(read("app/login/page.tsx")).toContain("const next = afterSignIn(sp.next);");
    expect(read("app/(app)/home/page.tsx")).not.toContain("login?next=/home");
    expect(read("lib/media/download-post.ts")).not.toContain("login?next=/home");
  });
});
