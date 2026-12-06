import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
  Owner, 2026-12-05: "anonymous users should not see this you have reached free daily or weekly limit. I told you only use
  sign in for anonymous users and the daily and weekly limit only applies to users who have signed in."

  A guest's Download once met the per-network WEEKLY cap and the per-network DAILY cap, which answered with "Weekly limit
  reached. Upgrade to Pro" — and the download manager opened the full-screen Upgrade to Pro sheet for a signed-out
  visitor. Every guest refusal is now the sign-in answer, on the server and again in the browser.
*/

const src = (f: string) => readFileSync(f, "utf8");
/** Every `return { allowed: false … }` in the quota that names a period must be a signed-in one. */
const guestLimitLeaks = (code: string) =>
  code
    .split("\n")
    .filter((l) => /return .*allowed: false.*period: "(day|week)"/.test(l))
    .filter((l) => !/userId \?|shared: true|phoneKeys|for \(const pk/.test(l));

describe("a guest is only ever asked to sign in", () => {
  it("the quota never answers a guest with a daily or weekly limit", () => {
    const q = src("lib/api/download-quota.ts");
    expect(guestLimitLeaks(q)).toEqual([]);
    expect(q).toContain("if (!r.allowed && !userId) return { allowed: false, used: 0, limit, plan, signIn: true, userId: null };");
    // teeth: the old weekly line is caught
    expect(guestLimitLeaks(`    if ((await peekWeekly(key)) >= weekly) return { allowed: false, used: weekly, limit: weekly, plan, period: "week", userId };`)).toHaveLength(1);
  });

  it("the browser turns any limit sentence for a guest into the sign-in sheet", () => {
    expect(src("features/downloads/manager.ts")).toContain(
      'const reason = !hasAuthCookie() && /^(Daily|Weekly) (download )?limit reached/.test(raw) ? "Sign in to keep downloading." : raw;',
    );
    const player = src("features/downloads/download-player.tsx");
    expect(player).toContain('if (res.status === 401 || (res.status === 429 && !hasAuthCookie())) {');
    expect(player).toContain('error === "sign-in"');
  });

  it("the guest refusal says only 'Sign in to keep downloading' — no 'free download for today'", () => {
    const route = src("app/api/download/route.ts");
    expect(route).toContain('const GUEST_SIGN_IN_MESSAGE = "Sign in to keep downloading.";');
    expect(route).not.toMatch(/download for today/i);
    // the progress card shows Sign in, never "Save failed" / Retry, for that refusal
    const card = src("features/downloads/floating-progress.tsx");
    expect(card).toContain('const signInHit = task?.status === "failed" && /^Sign in to keep downloading/.test(task.error ?? "");');
    expect(card).toContain('? "Sign in to keep downloading"');
    expect(card).toContain(") : limitHit ? null : task.status === \"failed\" ? (");
  });

  it("the limit memory and the Upgrade to Pro check are members-only", () => {
    const state = src("features/downloads/limit-state.ts");
    expect(state).toContain('if (typeof window === "undefined" || !hasAuthCookie()) return null;');
    expect(state).toContain('if (typeof window === "undefined" || !hasAuthCookie()) return;');
  });
});
