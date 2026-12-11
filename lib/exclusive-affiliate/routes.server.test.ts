import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/**
 * The Exclusive affiliate routes (0317/0318): who may call what, that identity is ALWAYS the session (never a member id
 * from the browser), that admin money actions need the fresh-password gate, that checkout attributes the click BEFORE
 * opening the payment and never fails because of it, and that the click route only hands the browser a click id.
 * The rules themselves are the database's — proven against the real SQL in supabase/tests/0318_exclusive_affiliate.pglite.mjs.
 */

let db: FakeDb;
let session: { id: string; email?: string } | null = null;
let adminOk = true;
let reauthed = true;
const order: string[] = [];

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void Promise.resolve().then(fn) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: session } }) } }) }));
vi.mock("@/lib/rate-limit", () => ({ trackLimiter: { limit: async () => ({ success: true }) } }));
vi.mock("@/lib/landing/settings", () => ({ getLandingSettings: async () => ({ frenzRewards: { exclusiveAffiliate: {} } }) }));
vi.mock("@/lib/admin/require-admin", () => ({ requireAdminApi: async () => (adminOk ? { ok: true, user: { id: "admin-1" } } : { ok: false, response: NextResponse.json({ error: "Not found" }, { status: 404 }) }) }));
vi.mock("@/lib/admin/guard", () => ({ getAdminUser: async () => (adminOk ? { id: "admin-1" } : null) }));
vi.mock("@/lib/admin/reauth", () => ({ hasRecentReauth: async () => reauthed }));
vi.mock("@/lib/exclusive-affiliate/notify", () => ({ notifyAdminsOfApplication: vi.fn(async () => undefined), notifyMemberOfDecision: vi.fn(async () => undefined) }));
vi.mock("@/lib/sub/server", () => ({
  startSubCheckout: vi.fn(async () => {
    order.push("checkout");
    return { ok: true, url: "https://pay.example/abc", reused: false };
  }),
}));
vi.mock("@/lib/payments/router", () => ({ paymentMarket: () => "other", paymentCountry: () => null }));

const member = await import("@/app/api/exclusive-affiliate/route");
const history = await import("@/app/api/exclusive-affiliate/history/route");
const link = await import("@/app/api/exclusive-affiliate/link/route");
const optIn = await import("@/app/api/exclusive-affiliate/opt-in/route");
const adminList = await import("@/app/api/admin/exclusive-affiliates/route");
const adminOne = await import("@/app/api/admin/exclusive-affiliates/[userId]/route");
const adminCommissions = await import("@/app/api/admin/exclusive-affiliates/commissions/route");
const click = await import("@/app/x/[code]/[[...creator]]/route");
const checkout = await import("@/app/api/sub/checkout/route");
const { startSubCheckout } = await import("@/lib/sub/server");

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const CREATOR = "33333333-3333-4333-8333-333333333333";
const CLICK = "44444444-4444-4444-8444-444444444444";
const CLICK2 = "55555555-5555-4555-8555-555555555555";
const json = (url: string, body: unknown, headers: Record<string, string> = {}) => new Request(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const params = <T,>(p: T) => ({ params: Promise.resolve(p) });

beforeEach(() => {
  session = { id: ME, email: "me@example.com" };
  adminOk = true;
  reauthed = true;
  order.length = 0;
  vi.mocked(startSubCheckout).mockClear();
  db = fakeDb({
    exclusive_affiliates: [],
    exclusive_affiliate_commissions: [{ id: "c1", affiliate_id: ME, creator_id: CREATOR, subscriber_id: OTHER, status: "paid", link_kind: "creator", purchase_kind: "first", months: 1, price_cents: 1000, commission_cents: 100, basis: "price", rate_bp: 1000, fixed_cents: null, created_at: "2026-11-01T10:00:00Z", release_at: "2026-11-15T10:00:00Z", paid_at: "2026-11-15T10:10:00Z", reversed_at: null, reversal_reason: null, hold_reason: null }],
    profiles: [
      { id: CREATOR, handle: "creator1", display_name: "Creator", is_suspended: false, is_hidden: false },
      { id: OTHER, handle: "subscriber1", display_name: "Sub" },
    ],
    exclusive_affiliate_creator_optins: [],
    financial_audit_log: [],
  });
  db.rpc.xaff_apply = vi.fn(() => ({ data: { ok: true, status: "pending" }, error: null }));
  db.rpc.xaff_release = vi.fn(() => ({ data: { ok: true, retried: 0, released: 0, paid: 0 }, error: null }));
  db.rpc.xaff_affiliate_summary = vi.fn(() => ({ data: { clicks: 3, referred_subscribers: 1 }, error: null }));
  db.rpc.xaff_admin_decide = vi.fn(() => ({ data: { ok: true, status: "approved", code: "ab2cd9xz" }, error: null }));
  db.rpc.xaff_admin_set_terms = vi.fn(() => ({ data: { ok: true }, error: null }));
  db.rpc.xaff_admin_commission = vi.fn(() => ({ data: { ok: true, status: "cancelled" }, error: null }));
  db.rpc.xaff_admin_summary = vi.fn(() => ({ data: { applicants: 1, ranking: [] }, error: null }));
  db.rpc.xaff_attribute = vi.fn(() => {
    order.push("attribute");
    return { data: { ok: true, changed: true }, error: null };
  });
  db.rpc.xaff_record_click = vi.fn(() => ({ data: { ok: true, click_id: CLICK, creator_id: CREATOR }, error: null }));
});

describe("member routes — the session is the only identity", () => {
  it("signed out: 401 everywhere, nothing called", async () => {
    session = null;
    expect((await member.GET()).status).toBe(401);
    expect((await member.POST(json("https://x/api/exclusive-affiliate", { channels: "Instagram", acceptTerms: true }))).status).toBe(401);
    expect((await history.GET(new Request("https://x/api/exclusive-affiliate/history"))).status).toBe(401);
    expect((await link.POST(json("https://x/l", { handle: "creator1" }))).status).toBe(401);
    expect((await optIn.POST(json("https://x/o", { optedIn: true }))).status).toBe(401);
    expect(db.rpc.xaff_apply).not.toHaveBeenCalled();
  });

  it("apply: the session member, terms must be accepted, no member id can be smuggled in", async () => {
    expect((await member.POST(json("https://x/a", { channels: "Instagram" }))).status).toBe(400);
    expect((await member.POST(json("https://x/a", { channels: "Instagram", acceptTerms: true, userId: OTHER }))).status).toBe(400);
    const ok = await member.POST(json("https://x/a", { channels: "Instagram and WhatsApp", acceptTerms: true }));
    expect(ok.status).toBe(200);
    expect(db.rpc.xaff_apply).toHaveBeenCalledWith(expect.objectContaining({ p_user: ME, p_channels: "Instagram and WhatsApp" }));
  });

  it("a duplicate application is refused with the database's reason", async () => {
    db.rpc.xaff_apply = vi.fn(() => ({ data: { ok: false, reason: "pending" }, error: null }));
    const r = await member.POST(json("https://x/a", { channels: "Instagram", acceptTerms: true }));
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/already being reviewed/);
  });

  it("history: the affiliate's own rows, naming the creator — never the subscriber", async () => {
    const j = await (await history.GET(new Request("https://x/h"))).json();
    expect(j.items).toHaveLength(1);
    expect(j.items[0]).toMatchObject({ commissionCents: 100, status: "paid", creator: { handle: "creator1" } });
    expect(JSON.stringify(j)).not.toContain(OTHER);
    expect(JSON.stringify(j)).not.toContain("subscriber1");
  });

  it("a creator link: refused unless the member is an APPROVED affiliate and the creator opted in", async () => {
    expect((await link.POST(json("https://x/l", { handle: "creator1" }))).status).toBe(403);
    db.tables.exclusive_affiliates!.push({ user_id: ME, status: "approved", code: "ab2cd9xz" });
    const refused = await link.POST(json("https://x/l", { handle: "creator1" }));
    expect(refused.status).toBe(409);
    db.tables.exclusive_affiliate_creator_optins!.push({ creator_id: CREATOR, opted_in: true });
    const j = await (await link.POST(json("https://x/l", { handle: "@Creator1" }))).json();
    expect(j.url).toMatch(/\/x\/ab2cd9xz\/creator1$/);
  });

  it("opt-in writes only the session creator's own row", async () => {
    expect((await optIn.POST(json("https://x/o", { optedIn: true, creatorId: OTHER }))).status).toBe(400);
    expect((await optIn.POST(json("https://x/o", { optedIn: true }))).status).toBe(200);
    expect(db.tables.exclusive_affiliate_creator_optins).toEqual([expect.objectContaining({ creator_id: ME, opted_in: true })]);
  });
});

describe("admin routes", () => {
  it("not an admin: 404 for list / decide / detail; money actions 403, nothing called", async () => {
    adminOk = false;
    expect((await adminList.GET(new Request("https://x/a"))).status).toBe(404);
    expect((await adminList.POST(json("https://x/a", { userId: ME, action: "approve" }))).status).toBe(404);
    expect((await adminOne.GET(new Request("https://x/a"), params({ userId: ME }))).status).toBe(404);
    expect((await adminOne.POST(json("https://x/a", { rateBp: 2000, basis: null, fixedCents: null }), params({ userId: ME }))).status).toBe(403);
    expect((await adminCommissions.POST(json("https://x/a", { id: CLICK, action: "reverse", note: "fraud" }))).status).toBe(403);
    expect(db.rpc.xaff_admin_decide).not.toHaveBeenCalled();
    expect(db.rpc.xaff_admin_commission).not.toHaveBeenCalled();
    expect(db.rpc.xaff_admin_set_terms).not.toHaveBeenCalled();
  });

  it("a decision is the session admin's, server-side", async () => {
    const r = await adminList.POST(json("https://x/a", { userId: ME, action: "approve", note: "ok" }));
    expect(r.status).toBe(200);
    expect(db.rpc.xaff_admin_decide).toHaveBeenCalledWith(expect.objectContaining({ p_user: ME, p_action: "approve", p_admin: "admin-1" }));
    expect((await adminList.POST(json("https://x/a", { userId: ME, action: "delete" }))).status).toBe(400);
  });

  it("money actions need a fresh password (stale admin: REAUTH_REQUIRED, nothing moves)", async () => {
    reauthed = false;
    const r = await adminCommissions.POST(json("https://x/a", { id: CLICK, action: "reverse", note: "fraud" }));
    expect(r.status).toBe(403);
    expect((await r.json()).code).toBe("REAUTH_REQUIRED");
    expect(db.rpc.xaff_admin_commission).not.toHaveBeenCalled();
    reauthed = true;
    expect((await adminCommissions.POST(json("https://x/a", { id: CLICK, action: "cancel", note: "fraud" }))).status).toBe(200);
    expect(db.rpc.xaff_admin_commission).toHaveBeenCalledWith(expect.objectContaining({ p_id: CLICK, p_action: "cancel", p_admin: "admin-1" }));
    expect((await adminCommissions.POST(json("https://x/a", { id: CLICK, action: "cancel", note: "x" }))).status).toBe(400);
  });
});

describe("GET /x/<code>[/<handle>] — the click", () => {
  it("records the click, lands on the creator's Exclusive tab with xref, and sets the httpOnly cookie", async () => {
    session = null;
    const r = await click.GET(new Request("https://frenzsave.com/x/ab2cd9xz/creator1"), params({ code: "ab2cd9xz", creator: ["creator1"] }));
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toBe(`https://frenzsave.com/creator1?tab=sub&xref=${CLICK}`);
    const cookie = r.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`frenz_xref=${CLICK}`);
    expect(cookie.toLowerCase()).toContain("httponly");
    expect(db.rpc.xaff_record_click).toHaveBeenCalledWith(expect.objectContaining({ p_code: "ab2cd9xz", p_creator: CREATOR, p_visitor: null }));
  });

  it("a signed-in visitor is passed to the database (attributed at once)", async () => {
    await click.GET(new Request("https://frenzsave.com/x/ab2cd9xz/creator1"), params({ code: "ab2cd9xz", creator: ["creator1"] }));
    expect(db.rpc.xaff_record_click).toHaveBeenCalledWith(expect.objectContaining({ p_visitor: ME }));
  });

  it("a link that tracks nothing (bad code, paused, not opted in) still lands somewhere and sets no cookie", async () => {
    db.rpc.xaff_record_click = vi.fn(() => ({ data: { ok: false, reason: "creator_not_opted_in", creator_id: CREATOR }, error: null }));
    const r = await click.GET(new Request("https://frenzsave.com/x/ab2cd9xz/creator1"), params({ code: "ab2cd9xz", creator: ["creator1"] }));
    expect(r.headers.get("location")).toBe("https://frenzsave.com/creator1?tab=sub");
    expect(r.headers.get("set-cookie")).toBeNull();
    const bad = await click.GET(new Request("https://frenzsave.com/x/NOPE"), params({ code: "NOPE" }));
    expect(bad.headers.get("location")).toBe("https://frenzsave.com/");
  });
});

describe("checkout attributes the click BEFORE the payment opens, and never fails because of it", () => {
  // 2026-12-11: the Exclusive checkout is Korapay for members in Africa — the pick in the body, the place from the edge
  const body = { creatorId: CREATOR, returnPath: "/creator1?tab=sub", region: "africa" };
  const json = (url: string, b: unknown, headers: Record<string, string> = {}) => new Request(url, { method: "POST", headers: { "content-type": "application/json", "cf-ipcountry": "NG", ...headers }, body: JSON.stringify(b) });
  it("cookie ids and the URL's xref are claimed for the session member, then checkout opens", async () => {
    const r = await checkout.POST(json("https://x/api/sub/checkout", { ...body, xref: CLICK2 }, { cookie: `a=b; frenz_xref=${CLICK}` }));
    expect(r.status).toBe(200);
    expect(order).toEqual(["attribute", "attribute", "checkout"]);
    const calls = vi.mocked(db.rpc.xaff_attribute as (a: Record<string, unknown>) => unknown).mock.calls.map((c) => c[0]);
    expect(calls.every((a) => a.p_subscriber === ME)).toBe(true);
    expect(new Set(calls.map((a) => a.p_click))).toEqual(new Set([CLICK, CLICK2]));
  });

  it("no click: no attribution call at all", async () => {
    await checkout.POST(json("https://x/api/sub/checkout", body));
    expect(order).toEqual(["checkout"]);
  });

  it("an attribution failure never blocks the checkout", async () => {
    db.rpc.xaff_attribute = vi.fn(() => ({ data: null, error: { message: "boom" } }));
    const r = await checkout.POST(json("https://x/api/sub/checkout", { ...body, xref: CLICK }));
    expect(r.status).toBe(200);
    expect(startSubCheckout).toHaveBeenCalledTimes(1);
  });

  it("a malformed xref is refused by the strict body (the price can never be named either)", async () => {
    expect((await checkout.POST(json("https://x/api/sub/checkout", { ...body, xref: "not-a-click" }))).status).toBe(400);
    expect((await checkout.POST(json("https://x/api/sub/checkout", { ...body, priceCents: 1 }))).status).toBe(400);
  });
});
