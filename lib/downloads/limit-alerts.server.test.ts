import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/* Owner 2026-12-01: limit hits in Admin → Live activity, and a push to the admins (who, when, the link, details). */

const events: { type: string; userId: unknown; metadata: Record<string, unknown> }[] = [];
vi.mock("@/lib/analytics/events", () => ({ trackEvent: (type: string, i: { userId?: unknown; metadata?: Record<string, unknown> }) => void events.push({ type, userId: i.userId, metadata: i.metadata ?? {} }) }));
const pushes: { to: string; title: string; body: string; url: string }[] = [];
vi.mock("@/lib/push/web-push", () => ({ sendPushToUser: async (to: string, p: { title: string; body: string; url: string }) => void pushes.push({ to, ...p }) }));
vi.mock("@/lib/support/chat", () => ({ resolveAdminUserIds: async () => ["admin-1", "admin-2"] }));
const locks = new Set<string>();
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => ({
      insert: async (row: { key: string }) => {
        if (t !== "admin_alerts") return { error: null };
        if (locks.has(row.key)) return { error: { code: "23505" } };
        locks.add(row.key);
        return { error: null };
      },
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { handle: "emma", display_name: "Emma" } }) }) }),
    }),
  }),
}));

const { recordLimitHit } = await import("./limit-alerts");
const hit = { userId: "u1", plan: "free", period: "day" as const, limit: 3, link: "https://www.tiktok.com/@a/video/123?x=1", country: "NG" };

beforeEach(() => {
  events.length = 0;
  pushes.length = 0;
  locks.clear();
});

describe("a download-limit hit", () => {
  it("is in Live activity with who, which limit, the link (no query) and the country", async () => {
    await recordLimitHit(hit);
    expect(events).toEqual([{ type: "download_limit_hit", userId: "u1", metadata: { period: "day", plan: "free", audience: "member", limit: 3, link: "tiktok.com/@a/video/123", country: "NG", shared: false } }]);
  });
  it("pushes every admin, naming the member, the limit, the country and the link", async () => {
    await recordLimitHit({ ...hit, shared: true });
    expect(pushes.map((p) => p.to)).toEqual(["admin-1", "admin-2"]);
    expect(pushes[0]!.title).toBe("Download limit reached");
    expect(pushes[0]!.body).toContain("Emma (@emma) · Free · daily limit (3)");
    expect(pushes[0]!.body).toContain("Shared with another account on this phone");
    expect(pushes[0]!.body).toContain("NG · tiktok.com/@a/video/123");
    expect(pushes[0]!.url).toBe("/admin#activity");
  });
  it("🔴 pushes once per person per limit per day — every hit is still in Live activity", async () => {
    await recordLimitHit(hit);
    await recordLimitHit(hit);
    await recordLimitHit({ ...hit, period: "week" });
    expect(events).toHaveLength(3);
    expect(pushes).toHaveLength(4); // the day once + the week once, to two admins
  });
  it("a guest is named as a guest", async () => {
    await recordLimitHit({ ...hit, userId: null, period: "sign_in", limit: null, device: "dev-1" });
    expect(events[0]!.metadata).toMatchObject({ audience: "guest", period: "sign_in" });
    expect(pushes[0]!.body).toContain("A guest · Free · guest download — asked to sign in");
  });
});
