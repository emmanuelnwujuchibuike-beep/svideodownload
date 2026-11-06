import { beforeEach, describe, expect, it, vi } from "vitest";

const deduct = vi.fn();
const audit = vi.fn();
let gate: { ok: true; user: { id: string } } | { ok: false; response: Response };

vi.mock("@/lib/admin/financial-gate", () => ({ requireFinancialAdmin: async () => gate, auditAdminAction: (...a: unknown[]) => audit(...a) }));
vi.mock("@/lib/admin/guard", () => ({ getAdminUser: async () => null }));
vi.mock("@/lib/admin/lock", () => ({ deductCoinWallet: (...a: unknown[]) => deduct(...a) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

const { GET, POST } = await import("./route");

const BODY = { accountNumber: "1234567890", amountCents: 500, category: "fraud", reason: "Stolen card deposits", pin: "135792", idempotencyKey: "adm_0123456789abcdef" };
const call = (b: unknown) => POST(new Request("http://x/api/admin/wallet/coin-deduct", { method: "POST", body: JSON.stringify(b) }));

describe("POST /api/admin/wallet/coin-deduct", () => {
  beforeEach(() => {
    deduct.mockReset();
    audit.mockReset();
    gate = { ok: true, user: { id: "admin-1" } };
  });

  it("without the admin gate nothing is deducted", async () => {
    gate = { ok: false, response: new Response("no", { status: 403 }) };
    expect((await call(BODY)).status).toBe(403);
    expect(deduct).not.toHaveBeenCalled();
  });

  it("refuses a bad category, a short reason, a large amount, a missing PIN and unknown fields", async () => {
    for (const bad of [{ ...BODY, category: "because" }, { ...BODY, reason: "abc" }, { ...BODY, amountCents: 100_001 }, { ...BODY, amountCents: -5 }, { ...BODY, pin: undefined }, { ...BODY, extra: 1 }]) {
      expect((await call(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(deduct).not.toHaveBeenCalled();
  });

  it("passes the signed-in admin to the door, never one from the request", async () => {
    deduct.mockResolvedValue({ ok: true, deductionId: "d1", duplicate: false });
    const res = await call(BODY);
    expect(res.status).toBe(200);
    expect(deduct.mock.calls[0]![0]).toBe("admin-1");
    expect(deduct.mock.calls[0]![1]).toMatchObject({ accountNumber: "1234567890", amountCents: 500, category: "fraud" });
    expect(audit).not.toHaveBeenCalled();
  });

  it("a refusal is answered and audited, and the PIN is never in the audit", async () => {
    deduct.mockResolvedValue({ ok: false, status: 409, reason: "insufficient", error: "That wallet only has $1.00 available." });
    const res = await call(BODY);
    expect(res.status).toBe(409);
    expect(audit.mock.calls[0]![1]).toBe("admin_coin_deduction_refused");
    expect(JSON.stringify(audit.mock.calls[0])).not.toContain(BODY.pin);
  });

  it("the lookup is admin only", async () => {
    expect((await GET(new Request("http://x/api/admin/wallet/coin-deduct?account=1234567890"))).status).toBe(404);
  });
});
