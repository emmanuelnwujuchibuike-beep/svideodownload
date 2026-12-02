import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { API_ENDPOINTS } from "@/lib/platform/api-registry";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

/**
 * Owner, 2026-12-02: "there are push and email campaigns that have been running on schedule since and I want to stop them — I
 * thought they were instant and one time. Make a way admin can stop an email and push campaign."
 */
describe("Stop all campaigns", () => {
  const store = read("lib/notifications/campaigns/store.ts");
  const runner = read("lib/notifications/campaigns/runner.ts");
  const chat = read("lib/notifications/chat-reminders.ts");
  const ok = (s: string, r: string, c: string) =>
    // every active campaign is paused, audited, compare-and-set on its status
    s.includes('.from("notification_campaigns").select("key, status, updated_at").eq("status", "active")') &&
    s.includes('audit(actorId, row.key, "campaign.stop_all"') &&
    s.includes('.update(patch).eq("key", row.key).eq("status", "active")') &&
    // and both senders send ONLY for active rows — so a paused one sends nothing
    r.includes('.eq("status", "active")') &&
    c.includes('if (error || !row || row.status !== "active") return null;');
  it("pauses every running campaign, and the senders honour it", () => expect(ok(store, runner, chat)).toBe(true));
  it("teeth: a sender that ignores the status, or a stop that skips the audit, fails", () => {
    expect(ok(store, runner.replace('.eq("status", "active")', ""), chat)).toBe(false);
    expect(ok(store, runner, chat.replace('row.status !== "active"', "false"))).toBe(false);
    expect(ok(store.replace('"campaign.stop_all"', '"x"'), runner, chat)).toBe(false);
  });
  it("is an admin route, declared, with a button that confirms on the second tap", () => {
    const route = read("app/api/admin/notification-campaigns/stop-all/route.ts");
    expect(route).toContain("const gate = await requireAdminApi();");
    expect(API_ENDPOINTS.some((x) => x.path === "/api/admin/notification-campaigns/stop-all" && x.method === "POST")).toBe(true);
    const ui = read("features/admin/notification-campaigns/campaign-centre.tsx");
    expect(ui).toContain('const running = useMemo(() => (list ?? []).filter((c) => c.stored === "active"), [list]);');
    expect(ui).toContain('{stopArmed ? "Tap again to stop them all"');
  });
});
