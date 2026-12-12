import { existsSync, readFileSync } from "node:fs";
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

describe("owner 2026-12-12: the last 24 hours, people in your location first, a Hi, the waving boy", () => {
  it("24 hours; near = the viewer's place against PUBLIC locations only; near people first", async () => {
    const { DOWNLOADING_NOW_WINDOW_MS } = await import("@/lib/social/downloading-now");
    expect(DOWNLOADING_NOW_WINDOW_MS).toBe(24 * 60 * 60_000);
    const src = read("lib/social/downloading-now.ts");
    expect(src).toContain('db.from("member_locations").select("user_id, country_code, city").eq("visibility", "public").in("user_id", ids)');
    expect(src).toContain("[...out.filter((p) => p.near), ...out.filter((p) => !p.near)].slice(0, limit)");
  });
  it("the heading claims 'in your location' only when someone shown is near; Hi and Add friend on each row", () => {
    const ui = read("features/social/downloading-now-prompt.tsx");
    expect(ui).toContain('{anyNear ? "People in your location who recently saved" : "People who recently saved on Frenz"}');
    expect(ui).toContain("Add them and send a Hi.");
    expect(ui).toContain('fetch("/api/social/say-hi"');
    expect(ui).toContain('src="/brand/chat-pair-art.webp"');
    expect(existsSync(join(process.cwd(), "public/brand/chat-pair-art.webp"))).toBe(true);
  });
  it("Hi goes through the message gate first (blocks, their privacy) and sends only Hi", () => {
    const route = read("app/api/social/say-hi/route.ts");
    expect(route.indexOf("getOrCreateConversation(user.id")).toBeLessThan(route.indexOf('sendMessage(user.id, conv.id, "Hi")'));
    expect(route).toContain('{ status: 401 }');
  });
  it("a Hi to someone who only takes messages from people they follow goes as a MESSAGE REQUEST, not a failure (owner 2026-12-12)", () => {
    const route = read("app/api/social/say-hi/route.ts");
    expect(route).toContain("getOrCreateConversation(user.id, to, { allowRequest: true })");
    expect(route).toContain("notifyMessageRequest(db");
    const gate = read("lib/social/messages.ts");
    // only the followers policy gives way; "off" and blocks still refuse
    expect(gate).toContain('if ((count ?? 0) === 0 && !opts.allowRequest) return { ok: false, reason: "followers" };');
    expect(gate).toContain('if (policy === "off") return { ok: false, reason: "off" };');
    // teeth: the old route without the request option would fail this
    expect("getOrCreateConversation(user.id, parsed.data.to)").not.toContain("allowRequest");
  });
});
