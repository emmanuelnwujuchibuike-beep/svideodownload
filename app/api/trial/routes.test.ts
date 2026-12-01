import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/* The two HTTP doors of the trial (Phase 4C): the member's start route and the admin's settings route. */
let sessionUser: { id: string; email: string } | null = null;
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: sessionUser } }) } }) }));
const starts: unknown[][] = [];
vi.mock("@/lib/trial/engine", () => ({
  startTrialCheckout: async (...a: unknown[]) => (starts.push(a), { ok: true, url: "https://checkout.paystack.com/x" }),
  cancelTrial: async (id: string) => ({ ok: true, endsAt: "2026-12-04T12:00:00Z", already: false, id }),
  getTrialStats: async () => ({ attempts: 2, byStatus: { initiated: 1, failed: 1 }, activated: 0, suspiciousAlerts: 0 }),
}));
let admin: { id: string } | null = null;
let sensitive: { ok: true; user: { id: string } } | { ok: false; response: Response } = { ok: false, response: Response.json({ code: "REAUTH_REQUIRED" }, { status: 403 }) };
vi.mock("@/lib/admin/require-admin", () => ({ getAdminUser: async () => admin }));
vi.mock("@/lib/admin/reauth", () => ({ requireSensitiveAdmin: async () => sensitive }));
const saves: unknown[][] = [];
vi.mock("@/lib/trial/config", () => ({
  getProTrialConfig: async () => ({ enabled: false, durationDays: 3, feeUsdCents: 10, ngnPerUsd: 2000, markets: ["NG"], notify: {}, pilot: { enabled: false, userIds: [] } }),
  saveProTrialConfig: async (patch: unknown, actor: string) => (saves.push([patch, actor]), (patch as { enabled?: boolean }).enabled ? { ok: false, status: 400, errors: ["locked"] } : { ok: true, config: {}, movedTrials: 0 }),
}));
vi.mock("@/lib/trial/paystack", () => ({ trialPaystackKey: async () => ({ ok: true, mode: "live", key: "sk_live_SUPER_SECRET" }) }));

const start = await import("./start/route");
const cancel = await import("./cancel/route");
const adminRoute = await import("../admin/pro-trial/route");

beforeEach(() => {
  sessionUser = null;
  starts.length = 0;
  saves.length = 0;
  admin = null;
  sensitive = { ok: false, response: Response.json({ code: "REAUTH_REQUIRED" }, { status: 403 }) };
});

describe("POST /api/trial/start", () => {
  it("signed out → 401, nothing started", async () => {
    const res = await start.POST(new Request("https://frenzsave.com/api/trial/start", { method: "POST" }));
    expect(res.status).toBe(401);
    expect(starts).toHaveLength(0);
  });
  it("🔴 uses the SESSION user and the edge country — a body naming another user, amount or currency is ignored", async () => {
    sessionUser = { id: "owner-1", email: "o@example.com" };
    const res = await start.POST(new Request("https://frenzsave.com/api/trial/start", { method: "POST", headers: { "cf-ipcountry": "NG", "content-type": "application/json" }, body: JSON.stringify({ userId: "attacker", amount: 1, currency: "USD", authorization: "AUTH_x" }) }));
    expect(await res.json()).toEqual({ url: "https://checkout.paystack.com/x" });
    expect(starts).toHaveLength(1);
    expect(starts[0]![0]).toEqual({ id: "owner-1", email: "o@example.com" });
    expect(starts[0]![1]).toBe("NG");
    expect(JSON.stringify(starts)).not.toMatch(/attacker|AUTH_x/);
  });
});

describe("POST /api/trial/cancel", () => {
  it("signed out → 401; signed in cancels the SESSION member's own trial only", async () => {
    expect((await cancel.POST()).status).toBe(401);
    sessionUser = { id: "owner-1", email: "o@example.com" };
    expect(await (await cancel.POST()).json()).toMatchObject({ ok: true, endsAt: "2026-12-04T12:00:00Z" });
  });
});

describe("/api/admin/pro-trial", () => {
  it("GET: a non-admin gets 403", async () => {
    expect((await adminRoute.GET()).status).toBe(403);
  });
  it("🔒 GET: an admin gets the config, stats and their own id — never the key", async () => {
    admin = { id: "admin-1" };
    const res = await adminRoute.GET();
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(JSON.parse(text)).toMatchObject({ me: "admin-1", paystack: { mode: "live", ready: true }, globalLocked: true, stats: { attempts: 2 } });
    expect(text).not.toContain("sk_live_SUPER_SECRET");
  });
  it("POST: without a fresh password the sensitive gate answers and nothing is saved", async () => {
    const res = await adminRoute.POST(new Request("https://x/api/admin/pro-trial", { method: "POST", body: JSON.stringify({ patch: { durationDays: 5 } }) }));
    expect(res.status).toBe(403);
    expect(saves).toHaveLength(0);
  });
  it("POST: with it, the patch is saved as the SESSION admin; a malformed body is refused", async () => {
    sensitive = { ok: true, user: { id: "admin-1" } };
    expect((await adminRoute.POST(new Request("https://x", { method: "POST", body: "not json" }))).status).toBe(400);
    expect((await adminRoute.POST(new Request("https://x", { method: "POST", body: JSON.stringify({ durationDays: 5 }) }))).status).toBe(400);
    const ok = await adminRoute.POST(new Request("https://x", { method: "POST", body: JSON.stringify({ patch: { durationDays: 5 } }) }));
    expect(ok.status).toBe(200);
    expect(saves).toEqual([[{ durationDays: 5 }, "admin-1"]]);
  });
  it("🔴 POST: switching the trial on for everyone is refused (Phase 4C lock)", async () => {
    sensitive = { ok: true, user: { id: "admin-1" } };
    const res = await adminRoute.POST(new Request("https://x", { method: "POST", body: JSON.stringify({ patch: { enabled: true } }) }));
    expect(res.status).toBe(400);
  });
});
