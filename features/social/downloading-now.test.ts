import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/downloads" }));


const { allowedToShow, PER_DAY, PER_WEEK, STAY_MS } = await import("./downloading-now-mount");
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

/** "Chat and meet others downloading on Frenz at the moment" (owner 2026-12-12). */
describe("when the prompt may show", () => {
  const noon = new Date(2026, 11, 12, 12, 0, 0).getTime();
  const H = 3_600_000;
  it("10 seconds after a download; at most 3 a day and 5 a week", () => {
    expect(STAY_MS).toBe(10_000);
    expect(PER_DAY).toBe(3);
    expect(PER_WEEK).toBe(5);
    expect(allowedToShow([], noon)).toBe(true);
    expect(allowedToShow([noon - H, noon - 2 * H], noon)).toBe(true);
  });
  it("teeth: a 4th time today, or a 6th this week, is refused", () => {
    expect(allowedToShow([noon - H, noon - 2 * H, noon - 3 * H], noon)).toBe(false);
    const days = [1, 2, 3, 4, 5].map((d) => noon - d * 24 * H);
    expect(allowedToShow(days, noon)).toBe(false);
    // older than a week no longer counts
    expect(allowedToShow([1, 2, 3, 4, 5].map((d) => noon - (d + 7) * 24 * H), noon)).toBe(true);
  });
});

describe("who may appear — real people only, and only those who could be suggested anyway", () => {
  const src = read("lib/social/downloading-now.ts");
  it("reads only who downloaded recently (never what), and every privacy rule applies", () => {
    expect(src).toContain('.from("downloads")\n    .select("user_id")');
    expect(src).toMatch(/p\.is_suspended \|\| p\.is_hidden \|\| p\.deletion_requested_at \|\| \(p\.visibility \?\? "public"\) !== "public"/);
    expect(src).toContain("show_in_recommendations === false");
    expect(src).toMatch(/optedOut\.has\(id\) \|\| exclude\.has\(id\)/);
    for (const t of ["friendships", "friend_requests", "blocks"]) expect(src).toContain(`db.from("${t}")`);
  });
  it("members only: the route refuses a guest, and an empty list shows no prompt", () => {
    expect(read("app/api/social/downloading-now/route.ts")).toContain('if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });');
    const mount = read("features/social/downloading-now-mount.tsx");
    expect(mount).toContain("if (busy.current || !hasAuthCookie() ||");
    expect(mount).toContain("if (dead || !m || !people.length) {");
    // waits for the History viewer (or any full-screen dialog) to close; never cancelled by leaving the page
    expect(mount).toContain(`'[role="dialog"][aria-modal="true"], dialog[open]'`);
    expect(mount).not.toContain("usePathname");
    expect(read("features/app-shell/deferred-shell.tsx")).toContain('import("@/features/social/downloading-now-mount")');
  });
});
