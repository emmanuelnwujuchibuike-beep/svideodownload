import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/*
  Phase 3 settings, end to end over the REAL PATCH / GET /api/notification-settings and an in-memory database:
  one channel of one category at a time, the marketing answer with its time and source, the session member's own
  row only, nothing else on the row moved, the saved state read back exactly — and the global switches still win
  at send time whatever a category says.
*/

let db: FakeDb;
let sessionUser: { id: string } | null = null;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/rate-limit", () => ({ trackLimiter: { limit: async () => ({ success: true }) } }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: sessionUser } }) } }) }));

const route = await import("@/app/api/notification-settings/route");
const { getEngagementPrefs, setEngagementChannel } = await import("./settings");
const { planChannels } = await import("./segments");
const { campaignByKey } = await import("./registry");

const A = "00000000-0000-4000-8000-000000000001";
const B = "00000000-0000-4000-8000-000000000002";
const patch = (body: unknown) => route.PATCH(new Request("http://x/api/notification-settings", { method: "PATCH", body: JSON.stringify(body) }));
const get = async () => (await route.GET(new Request("http://x/api/notification-settings"))).json();
const ch = (category: string, channel: "push" | "email", on: boolean) => patch({ engagementChannel: { category, channel, on } });
const row = (id: string) => db.tables.notification_settings!.find((r) => r.user_id === id);

beforeEach(() => {
  db = fakeDb({ notification_settings: [], push_subscriptions: [], gift_notify_prefs: [] });
  db.unique.notification_settings = [["user_id"]];
  sessionUser = { id: A };
});

describe("per-category channels (owner, 2026-11-06: email off until turned on, push always on)", () => {
  it("the email switch saves both ways and reads back exactly — after a 'reload' (a fresh GET); push reads on", async () => {
    for (const email of [true, false, true]) {
      expect((await ch("chat_reminders", "email", email)).status).toBe(200);
      const fresh = await get();
      expect(fresh.engagement.prefs.chat_reminders, String(email)).toEqual({ push: true, email });
      expect((await getEngagementPrefs(A)).prefs.chat_reminders).toEqual({ push: true, email });
    }
  });

  it("🔴 never chose: every category's email reads OFF", async () => {
    const fresh = await get();
    for (const c of ["onboarding", "feature_tips", "come_back", "chat_reminders"]) expect(fresh.engagement.prefs[c], c).toEqual({ push: true, email: false });
  });

  it("teeth: turning push off here is refused (400) and nothing is written", async () => {
    const res = await ch("chat_reminders", "push", false);
    expect(res.status).toBe(400);
    expect(row(A)).toBeUndefined();
  });

  it("changing one category's email moves nothing else — not other categories, or any global switch", async () => {
    db.tables.notification_settings!.push({ user_id: A, master_enabled: false, push_enabled: false, optional_email: false, marketing_email: false, engagement_prefs: { come_back: { email: true } }, updated_at: "2026-11-01T00:00:00.000000Z" });
    await ch("onboarding", "email", true);
    expect(row(A)).toMatchObject({ master_enabled: false, push_enabled: false, optional_email: false, marketing_email: false });
    const p = row(A)!.engagement_prefs as Record<string, { email: boolean }>;
    expect(p.onboarding!.email).toBe(true);
    expect(p.come_back!.email).toBe(true);
  });

  it("a member with no settings row gets one with only this choice (every other column keeps its default)", async () => {
    await ch("come_back", "email", true);
    expect(Object.keys(row(A)!).sort()).toEqual(["created_at", "engagement_prefs", "id", "updated_at", "user_id"].sort());
  });

  it("two taps at once (two categories' emails) — neither is lost (compare-and-set on updated_at)", async () => {
    db.tables.notification_settings!.push({ user_id: A, engagement_prefs: {}, updated_at: "2026-11-01T00:00:00.000000Z" });
    const [a, b] = await Promise.all([setEngagementChannel(A, "chat_reminders", "email", true), setEngagementChannel(A, "come_back", "email", true)]);
    expect(a.ok && b.ok).toBe(true);
    const p = row(A)!.engagement_prefs as Record<string, { email: boolean }>;
    expect([p.chat_reminders!.email, p.come_back!.email]).toEqual([true, true]);
  });

  it("only the SESSION member's row — signed out is 401; an unknown category or channel is refused", async () => {
    sessionUser = null;
    expect((await ch("chat_reminders", "email", true)).status).toBe(401);
    sessionUser = { id: A };
    expect((await ch("everything", "email", true)).status).toBe(400);
    expect((await ch("chat_reminders", "sms" as never, true)).status).toBe(400);
    expect((await patch({ engagementChannel: { category: "chat_reminders", channel: "email", on: true }, userId: B })).status).toBe(200);
    expect(row(B)).toBeUndefined();
    expect(db.tables.notification_settings!.map((r) => r.user_id)).toEqual([A]);
  });

  it("a database before 0322: the switch says so (503) and nothing is written", async () => {
    db.failOn.notification_settings = 'column "engagement_prefs" does not exist';
    const res = await ch("chat_reminders", "email", true);
    expect(res.status).toBe(503);
  });
});

describe("the global switches still win at send time, whatever a category says", () => {
  const chat = campaignByKey("chat_reminder_48h")!;
  const base = { categoryChoice: { push: true, email: true }, hasPushDevice: true, pushAllowed: true, hasEmail: true, optionalEmail: true, marketingEmail: null };
  it("notifications or push switched off globally: no push, even with the category's push on", () => {
    expect(planChannels(chat, { ...base, pushAllowed: false }).push).toEqual({ send: false, reason: "push_off" });
  });
  it("optional emails off globally: no email, even with the category's email on", () => {
    expect(planChannels(chat, { ...base, optionalEmail: false }).email).toEqual({ send: false, reason: "optional_email_off" });
  });
});

describe("the marketing answer (D1) — product updates, never mixed with social choices", () => {
  it("never answered: GET reports no answer and that product updates are ON (the policy), not 'opted in'", async () => {
    const m = (await get()).marketingEmail;
    expect(m).toMatchObject({ answer: null, effective: true, ready: true });
  });

  it("an explicit off is stored with its time and the 'settings' source, and reads back as off", async () => {
    expect((await patch({ marketingEmail: false })).status).toBe(200);
    expect(row(A)).toMatchObject({ marketing_email: false, marketing_email_source: "settings" });
    expect(row(A)!.marketing_email_at).toEqual(expect.any(String));
    expect((await get()).marketingEmail).toMatchObject({ answer: false, effective: false });
    expect((await patch({ marketingEmail: true })).status).toBe(200);
    expect((await get()).marketingEmail).toMatchObject({ answer: true, effective: true });
  });

  it("the marketing answer never touches the optional-email switch or a social category", async () => {
    await patch({ marketingEmail: false });
    expect(row(A)!.optional_email).toBeUndefined();
    expect(row(A)!.engagement_prefs).toBeUndefined();
  });
});
