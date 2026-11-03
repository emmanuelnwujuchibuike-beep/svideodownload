import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/*
  Engagement email click tracking (Phase 3): a signed send id, a once-only `clicked_at`, and a redirect the SERVER
  derives — never one the link carries. Real route, in-memory database.
*/

let db: FakeDb;
let limited = false;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/rate-limit", () => ({ clientId: () => "1.2.3.4", trackLimiter: { limit: async () => ({ success: !limited }) } }));
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key-for-hmac-derivation";

const { clickPath, verifyClickToken, recordClick, destinationFor } = await import("./click");
const { GET } = await import("@/app/api/n/[token]/route");
const { SITE_URL } = await import("@/lib/site");

const SEND = "5e000000-0000-4000-8000-000000000001";
const OTHER = "5e000000-0000-4000-8000-000000000002";
const CONV = "c0000000-0000-4000-8000-000000000003";
const token = (id: string) => clickPath(id)!.replace("/api/n/", "");
const open = (t: string) => GET(new Request(`${SITE_URL}/api/n/${t}`), { params: Promise.resolve({ token: t }) });

beforeEach(() => {
  limited = false;
  db = fakeDb({
    notification_campaign_sends: [
      { id: SEND, campaign_key: "chat_reminder_48h", user_id: "u1", channel: "email", ref: CONV, anchor: "a", status: "sent", clicked_at: null },
      { id: OTHER, campaign_key: "come_back_2d", user_id: "u2", channel: "email", ref: "", anchor: "b", status: "sent", clicked_at: null },
    ],
    conversations: [{ id: CONV, type: "direct" }],
  });
});

describe("the signed link", () => {
  it("names only the send — no member, address or conversation — and verifies back to it", () => {
    const p = clickPath(SEND)!;
    expect(p).toMatch(/^\/api\/n\/[0-9a-f-]{36}\.[A-Za-z0-9_-]{22}$/);
    expect(p).not.toContain(CONV);
    expect(verifyClickToken(token(SEND))).toBe(SEND);
  });

  it("a forged signature, another send's signature, or a malformed token verifies to nothing", () => {
    const [id, sig] = token(SEND).split(".") as [string, string];
    expect(verifyClickToken(`${id}.${"A".repeat(22)}`)).toBeNull();
    expect(verifyClickToken(`${OTHER}.${sig}`)).toBeNull();
    for (const bad of ["", "nope", `${id}`, `${id}.`, `../../etc.${sig}`, 42, null]) expect(verifyClickToken(bad)).toBeNull();
  });

  it("not a send id → no link (the email then links the page directly)", () => {
    expect(clickPath("https://evil.example")).toBeNull();
  });
});

describe("a click", () => {
  it("🔴 stamps clicked_at ONCE — a second click or a scanner's prefetch never moves it — and lands in the chat", async () => {
    const first = await recordClick(token(SEND), db.client() as never, new Date("2026-11-03T12:00:00Z"));
    expect(first).toEqual({ to: `/messages/${CONV}`, recorded: true });
    const second = await recordClick(token(SEND), db.client() as never, new Date("2026-11-03T13:00:00Z"));
    expect(second).toEqual({ to: `/messages/${CONV}`, recorded: false });
    expect(db.tables.notification_campaign_sends![0]!.clicked_at).toBe("2026-11-03T12:00:00.000Z");
  });

  it("🔴 two clicks at the same moment (a person and a mail scanner): recorded exactly once, the first time kept", async () => {
    const [a, b] = await Promise.all([
      recordClick(token(SEND), db.client() as never, new Date("2026-11-03T12:00:00Z")),
      recordClick(token(SEND), db.client() as never, new Date("2026-11-03T12:00:05Z")),
    ]);
    expect([a.recorded, b.recorded].filter(Boolean)).toHaveLength(1);
    expect(db.tables.notification_campaign_sends![0]!.clicked_at).toBe(a.recorded ? "2026-11-03T12:00:00.000Z" : "2026-11-03T12:00:05.000Z");
  });

  it("a secret chat's link opens the secret thread; a marketing campaign's link opens its own in-app page", async () => {
    db.tables.conversations![0]!.type = "secret";
    expect((await recordClick(token(SEND), db.client() as never)).to).toBe(`/messages/secret/${CONV}`);
    expect((await recordClick(token(OTHER), db.client() as never)).to).toBe("/home");
  });

  it("🔴 never an open redirect: the destination comes from the registry and the row, and anything off-site falls back home", async () => {
    expect(await destinationFor(db.client() as never, { campaign_key: "chat_reminder_48h", ref: "https://evil.example" })).toBe("/messages");
    expect(await destinationFor(db.client() as never, { campaign_key: "not_a_campaign", ref: "" })).toBe("/home");
  });

  it("the route: a genuine link redirects (302) to that page on this site, with no-store and no-referrer", async () => {
    const res = await open(token(SEND));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`${SITE_URL}/messages/${CONV}`);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("the route: a forged link goes home and stamps nothing; over the rate limit nothing is read or stamped", async () => {
    const res = await open(`${SEND}.${"A".repeat(22)}`);
    expect(res.headers.get("location")).toBe(`${SITE_URL}/`);
    limited = true;
    await open(token(SEND));
    expect(db.tables.notification_campaign_sends!.every((r) => r.clicked_at === null)).toBe(true);
  });
});
