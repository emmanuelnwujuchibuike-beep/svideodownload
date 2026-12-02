import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ADMIN_SECTIONS } from "@/lib/admin/sections";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

/**
 * Owner, 2026-12-02: "make admin can send to all or some or free or pro or business users alone an in page push notification that
 * they see the moment they come online, and some who install the app see it before coming online and still see it in page. The
 * messages should be instant and not any schedule."
 */
describe("admin broadcast: everyone, a plan, or chosen people — sent now", () => {
  const route = read("app/api/admin/broadcast/route.ts");
  const lib = read("lib/social/broadcasts.ts");
  const ok = (r: string, l: string) =>
    r.includes('targetPlan: z.enum(["all", "free", "pro", "business", "people"])') &&
    r.includes("userIds: z.array(z.string().uuid()).max(MAX_CHOSEN)") &&
    // the push goes out right after the response — never a schedule
    r.includes("runAfterResponse(() => fanOutBroadcastPush(res.targetIds, res.push));") &&
    l.includes('if (ids) q = q.in("id", ids);') &&
    // 2026-12-02: a plan is the member's CURRENT subscription (profiles has no plan column — every plan send failed), read in pages
    l.includes("if (subscriptionRowCurrent(s) && (s.plan === \"pro\" || s.plan === \"business\")) paid.set(s.user_id, s.plan);") &&
    l.includes('if (targetPlan === "free") return everyone.filter((id) => !paid.has(id));') &&
    !l.includes('.eq("plan", targetPlan)') &&
    l.includes("paginatedSelect") &&
    l.includes('await Promise.all(chunk.map((userId) => sendSmartPush(userId, push, "high", "system", "already-recorded")));');
  it("is wired", () => expect(ok(route, lib)).toBe(true));
  it("teeth: no chosen-people target, or a push not sent at once, fails", () => {
    expect(ok(route.replace(', "people"])', "])"), lib)).toBe(false);
    expect(ok(route.replace("runAfterResponse(() => fanOutBroadcastPush(res.targetIds, res.push));", ""), lib)).toBe(false);
    expect(ok(route, lib.replace('if (ids) q = q.in("id", ids);', ""))).toBe(false);
    // the old filter on a column that does not exist
    expect(ok(route, lib + '\nquery.eq("plan", targetPlan)')).toBe(false);
  });
  it("migration 0335 lets the table record a chosen-people send", () => {
    expect(read("supabase/migrations/0335_broadcast_chosen_people.sql")).toContain("check (target_plan in ('all', 'free', 'pro', 'business', 'people'))");
  });
  it("its own admin tab, with the composer in it (owner: every admin feature gets its own tab)", () => {
    expect(ADMIN_SECTIONS.some((s) => s.id === "broadcast")).toBe(true);
    const page = read("app/admin/page.tsx");
    expect(page).toMatch(/<AdminPanel id="broadcast">[\s\S]*?<BroadcastSection \/>/);
    expect(page).not.toMatch(/<TrendingEditor[\s\S]{0,200}<BroadcastComposer/);
  });
});

describe("the message on screen — at once when online, on opening otherwise", () => {
  const c = read("features/notifications/broadcast-in-page.tsx");
  const ok = (s: string) =>
    // live: the one notifications channel, no polling
    s.includes('if (row.type === "admin_broadcast" && row.id) void load(row.id);') &&
    // waiting: read on open, on return to the tab and on reconnect
    s.includes('document.addEventListener("visibilitychange", recheck);') &&
    s.includes('window.addEventListener("online", recheck);') &&
    s.includes('.eq("type", "admin_broadcast").eq("read", false)') &&
    // "Got it" marks it read
    s.includes('body: JSON.stringify({ ids: [current.id], action: "read" })') &&
    !/setInterval/.test(s);
  it("is wired, and mounted in the signed-in shell", () => {
    expect(ok(c)).toBe(true);
    expect(read("features/app-shell/app-shell-deferred.tsx")).toContain("<BroadcastInPage />");
    // no second banner for the same message
    expect(read("features/notifications/live-toast.tsx")).toContain('if (row.type === "admin_broadcast") return;');
  });
  it("teeth: no live listener, no reconnect check, or polling fails", () => {
    expect(ok(c.replace('if (row.type === "admin_broadcast" && row.id) void load(row.id);', ""))).toBe(false);
    expect(ok(c.replace('window.addEventListener("online", recheck);', ""))).toBe(false);
    expect(ok(c + "\nsetInterval(() => {}, 1000);")).toBe(false);
  });
});
