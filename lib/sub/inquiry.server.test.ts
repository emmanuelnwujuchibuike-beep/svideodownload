import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

import { cleanInquiryMessage, INQUIRY_OPENER, inquiryClientId, inquiryReady } from "./inquiry-rules";

/**
 * Exclusive price "as inquiry" (0360, owner 2026-12-18), through the REAL route and settings code on an in-memory
 * database. The chat helpers are spies: the assertions are on who each message is sent as, what it says, and its key.
 */
let db: FakeDb;
let sessionUser: { id: string } | null = null;
const sent: { sender: string; conv: string; body: string; clientId?: string }[] = [];
let canChat = true;

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: sessionUser } }) } }) }));
vi.mock("@/lib/rate-limit", () => ({ messageLimiter: { limit: async () => ({ success: true }) }, trackLimiter: { limit: async () => ({ success: true }) }, clientId: () => "ip" }));
vi.mock("@/lib/landing/settings", async () => {
  const { SUB_DEFAULTS } = await import("@/lib/rewards/config");
  return { getLandingSettings: async () => ({ frenzRewards: { sub: { ...SUB_DEFAULTS } } }) };
});
vi.mock("@/lib/social/messages", () => ({
  getOrCreateConversation: async () => (canChat ? { ok: true, id: "conv-1" } : { ok: false }),
  sendMessage: async (sender: string, conv: string, body: string, o: { clientId?: string } = {}) => {
    sent.push({ sender, conv, body, clientId: o.clientId });
    return { ok: true, id: `m${sent.length}` };
  },
}));

const CREATOR = "00000000-0000-4000-8000-000000000001";
const MEMBER = "00000000-0000-4000-8000-000000000002";
const AUTO = "Price: $20 · 4K AI film · 30 days";
const req = (body: unknown) => new Request("https://frenzsave.com/api/sub/inquire", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const inquire = async (body: unknown) => (await import("@/app/api/sub/inquire/route")).POST(req(body));

beforeEach(() => {
  sessionUser = { id: MEMBER };
  sent.length = 0;
  canChat = true;
  db = fakeDb({ creator_membership_settings: [{ creator_id: CREATOR, sub_active: true, sub_price_cents: 2000, pricing_mode: "inquiry", inquiry_message: AUTO }] });
});

describe("the rules", () => {
  it("a message is plain text, 1–1000 characters; empty clears it", () => {
    expect(cleanInquiryMessage("  hi  ")).toEqual({ ok: true, value: "hi" });
    expect(cleanInquiryMessage("   ")).toEqual({ ok: true, value: null });
    expect(cleanInquiryMessage(null)).toEqual({ ok: true, value: null });
    expect(cleanInquiryMessage("x".repeat(1001)).ok).toBe(false);
    expect(cleanInquiryMessage("<b>hi</b>").ok).toBe(false);
    expect(cleanInquiryMessage(5).ok).toBe(false);
  });
  it("inquiry needs a message; price never does", () => {
    expect(inquiryReady("inquiry", null)).toBe(false);
    expect(inquiryReady("inquiry", "x")).toBe(true);
    expect(inquiryReady("price", null)).toBe(true);
  });
  it("one key per member, creator, part and day — a UUID shape", () => {
    const a = inquiryClientId(MEMBER, CREATOR, "opener", "2026-12-18");
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(inquiryClientId(MEMBER, CREATOR, "opener", "2026-12-18")).toBe(a);
    expect(inquiryClientId(MEMBER, CREATOR, "auto", "2026-12-18")).not.toBe(a);
    expect(inquiryClientId(MEMBER, CREATOR, "opener", "2026-12-19")).not.toBe(a);
  });
});

describe("POST /api/sub/inquire", () => {
  it("🔴 posts the member's opener, then the creator's auto message in the creator's name, and answers the chat", async () => {
    const res = await inquire({ creatorId: CREATOR });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ conversationId: "conv-1", autoSent: true });
    expect(sent.map((m) => [m.sender, m.body])).toEqual([
      [MEMBER, INQUIRY_OPENER],
      [CREATOR, AUTO],
    ]);
    expect(sent[0]!.clientId).toBe(inquiryClientId(MEMBER, CREATOR, "opener"));
    expect(sent[1]!.clientId).toBe(inquiryClientId(MEMBER, CREATOR, "auto"));
  });
  it("teeth: a creator showing their price takes no inquiries, and nothing is sent", async () => {
    db.tables.creator_membership_settings![0]!.pricing_mode = "price";
    const res = await inquire({ creatorId: CREATOR });
    expect(res.status).toBe(409);
    expect(sent).toHaveLength(0);
  });
  it("no auto message, a paused creator, yourself, a blocked chat or no sign-in: nothing is sent", async () => {
    db.tables.creator_membership_settings![0]!.inquiry_message = null;
    expect((await inquire({ creatorId: CREATOR })).status).toBe(409);
    db.tables.creator_membership_settings![0]!.inquiry_message = AUTO;
    db.tables.creator_membership_settings![0]!.sub_active = false;
    expect((await inquire({ creatorId: CREATOR })).status).toBe(409);
    db.tables.creator_membership_settings![0]!.sub_active = true;
    sessionUser = { id: CREATOR };
    expect((await inquire({ creatorId: CREATOR })).status).toBe(400);
    sessionUser = { id: MEMBER };
    canChat = false;
    expect((await inquire({ creatorId: CREATOR })).status).toBe(403);
    sessionUser = null;
    expect((await inquire({ creatorId: CREATOR })).status).toBe(401);
    expect(sent).toHaveLength(0);
  });
});

describe("the creator's settings", () => {
  it("switching to inquiry needs a message; with one it saves, and back to price always works", async () => {
    const { saveSubSettings, getSubSettings } = await import("./server");
    db.tables.creator_membership_settings![0]!.pricing_mode = "price";
    db.tables.creator_membership_settings![0]!.inquiry_message = null;
    expect((await saveSubSettings(CREATOR, { pricingMode: "inquiry" })).ok).toBe(false);
    expect((await saveSubSettings(CREATOR, { pricingMode: "inquiry", inquiryMessage: AUTO })).ok).toBe(true);
    expect(await getSubSettings(CREATOR)).toMatchObject({ pricingMode: "inquiry", inquiryMessage: AUTO });
    expect((await saveSubSettings(CREATOR, { pricingMode: "price" })).ok).toBe(true);
    expect((await getSubSettings(CREATOR)).pricingMode).toBe("price");
    expect((await saveSubSettings(CREATOR, { pricingMode: "free" })).ok).toBe(false);
  });
});
