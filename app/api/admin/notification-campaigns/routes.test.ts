import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/*
  Phase 4: the admin campaign routes. Pinned: every route answers a non-admin exactly as if it did not exist; the test
  send goes ONLY to the administrator's own verified address or own devices (no recipient is read from the request),
  is rate-limited, writes nothing to the ledger, and does not happen when it cannot be audited.
*/

let db: FakeDb;
const gate = vi.hoisted(() => ({ user: null as null | { id: string; email?: string; email_confirmed_at?: string | null } }));
const sent = { emails: [] as { to: string; subject: string }[], pushes: [] as { userId: string; title: string; force?: boolean }[] };
const audit = { ok: true };

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/admin/require-admin", async () => {
  const { NextResponse } = await import("next/server");
  return { requireAdminApi: async () => (gate.user ? { ok: true, user: gate.user } : { ok: false, response: NextResponse.json({ error: "Not found" }, { status: 404 }) }) };
});
vi.mock("@/lib/platform/config-audit", () => ({
  recordConfigChangeStrict: async (i: { actorId: string; action?: string; surface: string; targetId: string }) => {
    if (!audit.ok) return false;
    db.tables.config_audit_log!.push({ actor_id: i.actorId, surface: i.surface, action: i.action, target_id: i.targetId, created_at: new Date().toISOString() });
    return true;
  },
}));
vi.mock("@/lib/email/member-email", () => ({
  sendAdminTestEmail: async (to: string, o: { subject: string }) => (sent.emails.push({ to, subject: `[TEST] ${o.subject}` }), "sent"),
  renderMemberEmail: (to: string, o: { subject: string }) => ({ to, subject: o.subject, html: "<p>x</p>", text: "x" }),
}));
vi.mock("@/lib/push/web-push", () => ({ sendPushToUser: async (userId: string, p: { title: string; force?: boolean }) => (sent.pushes.push({ userId, title: p.title, force: p.force }), { devices: 1, accepted: 1 }) }));

const list = await import("./route");
const item = await import("./[key]/route");
const test = await import("./test/route");
const estimate = await import("./estimate/route");
const preview = await import("./preview/route");
const report = await import("./report/route");
const deliveries = await import("./deliveries/route");

const ADMIN = { id: "a0000000-0000-4000-8000-00000000000a", email: "owner@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" };
const post = (body: unknown) => new Request("http://x/api", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
const params = (key: string) => ({ params: Promise.resolve({ key }) });

beforeEach(() => {
  db = fakeDb({ notification_campaigns: [], notification_campaign_sends: [], config_audit_log: [] });
  gate.user = ADMIN;
  sent.emails.length = 0;
  sent.pushes.length = 0;
  audit.ok = true;
});

describe("admin only", () => {
  it("🔴 every route answers a non-admin 404 and does nothing", async () => {
    gate.user = null;
    const answers = await Promise.all([
      list.GET(),
      list.POST(post({ campaign: {} })),
      item.PATCH(post({}), params("come_back_2d")),
      item.POST(post({ action: "activate", confirm: true }), params("come_back_2d")),
      test.POST(post({ key: "come_back_2d", channel: "email" })),
      estimate.POST(post({ key: "come_back_2d" })),
      preview.POST(post({ key: "come_back_2d" })),
      report.GET(new Request("http://x/api")),
      deliveries.GET(new Request("http://x/api")),
      deliveries.POST(post({ action: "retry", id: "x" })),
    ]);
    expect(answers.map((r) => r.status)).toEqual(Array(10).fill(404));
    expect(db.writes).toEqual([]);
    expect(sent.emails.length + sent.pushes.length).toBe(0);
  });
});

describe("the test send", () => {
  it("goes ONLY to the admin's own verified address — an address in the request is ignored — and is not in the ledger", async () => {
    const r = await test.POST(post({ key: "come_back_2d", channel: "email", to: "victim@example.com", userId: "someone-else" }));
    expect(r.status).toBe(200);
    expect(sent.emails).toEqual([{ to: "owner@example.com", subject: expect.stringMatching(/^\[TEST\] /) }]);
    expect(db.tables.notification_campaign_sends).toEqual([]);
  });

  it("a push test goes to the admin's own devices only", async () => {
    await test.POST(post({ key: "come_back_2d", channel: "push", userId: "someone-else" }));
    expect(sent.pushes).toEqual([{ userId: ADMIN.id, title: expect.stringMatching(/^\[TEST\] /), force: true }]);
  });

  it("refuses an unverified admin address, is rate-limited, and sends nothing it cannot audit", async () => {
    gate.user = { ...ADMIN, email_confirmed_at: null };
    expect((await test.POST(post({ key: "come_back_2d", channel: "email" }))).status).toBe(409);
    gate.user = ADMIN;
    for (let i = 0; i < 5; i++) expect((await test.POST(post({ key: "come_back_2d", channel: "push" }))).status).toBe(200);
    expect((await test.POST(post({ key: "come_back_2d", channel: "push" }))).status).toBe(429);
    db.tables.config_audit_log!.length = 0;
    audit.ok = false;
    expect((await test.POST(post({ key: "come_back_2d", channel: "push" }))).status).toBe(503);
    expect(sent.pushes).toHaveLength(5);
  });
});

describe("validation happens on the server", () => {
  it("an invalid campaign is refused with its issues, and nothing is stored", async () => {
    const r = await list.POST(post({ campaign: { name: "x" } }));
    expect(r.status).toBe(400);
    expect(((await r.json()) as { issues?: unknown }).issues).toBeTruthy();
    expect(db.tables.notification_campaigns).toEqual([]);
  });

  it("an unknown action and a malformed key are refused", async () => {
    expect((await item.POST(post({ action: "send_now" }), params("come_back_2d"))).status).toBe(400);
    expect((await item.POST(post({ action: "pause" }), params("../etc"))).status).toBe(404);
  });
});
