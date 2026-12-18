import { beforeEach, describe, expect, it, vi } from "vitest";

/* Admin bank transfers (0357): admins only, the password step-up on every action, a strict body, refusals audited. */

const s = vi.hoisted(() => ({ admin: true, reauth: true, audits: [] as string[], credited: [] as unknown[] }));

vi.mock("@/lib/admin/guard", () => ({ getAdminUser: async () => (s.admin ? { id: "a1" } : null) }));
vi.mock("@/lib/admin/financial-gate", () => ({
  requireFinancialAdmin: async () => (!s.admin ? { ok: false, response: Response.json({ error: "Forbidden" }, { status: 403 }) } : !s.reauth ? { ok: false, response: Response.json({ code: "REAUTH_REQUIRED" }, { status: 403 }) } : { ok: true, user: { id: "a1" } }),
  auditAdminAction: async (_a: string, action: string) => void s.audits.push(action),
}));
vi.mock("@/lib/bachs/client", () => ({ bachsFailureIsDefinite: () => true }));
vi.mock("@/lib/bachs/virtual-account-server", () => ({
  frenzVirtualAccount: async () => null,
  refreshFrenzVirtualAccount: async () => {
    throw new Error("FORBIDDEN (403)");
  },
  creditDepositByAdmin: async (input: { walletNumber: string }) => (s.credited.push(input), input.walletNumber === "1234567890" ? { ok: true, amountCents: 166 } : { ok: false, status: 404, error: "No member has that wallet number." }),
  rejectDepositByAdmin: async () => ({ ok: true }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      const result = { data: [], error: null, count: 2 };
      Object.assign(q, { select: () => q, order: () => q, limit: () => q, eq: () => q, then: (r: (v: typeof result) => unknown) => r(result) });
      return q;
    },
  }),
}));

const { GET, POST } = await import("./route");
const post = (body: unknown) => POST(new Request("http://t/", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  s.admin = true;
  s.reauth = true;
  s.audits = [];
  s.credited = [];
});

describe("admin bank transfers", () => {
  it("hides itself from non-admins", async () => {
    s.admin = false;
    expect((await GET(new Request("http://t/"))).status).toBe(404);
    expect((await post({ action: "reject", chargeId: "ch_1", note: "sent by mistake" })).status).toBe(403);
  });

  it("lists the waiting count for an admin", async () => {
    expect(await (await GET(new Request("http://t/?status=unmatched"))).json()).toMatchObject({ account: null, waiting: 2, deposits: [] });
  });

  it("refuses a loose body before anything else", async () => {
    expect((await post({ action: "credit", chargeId: "ch_1", walletNumber: "0123456789", note: "receipt" })).status).toBe(400);
    expect((await post({ action: "credit", chargeId: "ch_1", walletNumber: "1234567890", note: "x" })).status).toBe(400);
    expect((await post({ action: "credit", chargeId: "ch_1", walletNumber: "1234567890", note: "receipt sent", amountCents: 999999 })).status).toBe(400);
    expect(s.credited).toEqual([]);
  });

  it("needs the password re-entered", async () => {
    s.reauth = false;
    expect((await post({ action: "credit", chargeId: "ch_1", walletNumber: "1234567890", note: "receipt sent" })).status).toBe(403);
    expect(s.credited).toEqual([]);
  });

  it("credits by wallet number, and audits a refusal", async () => {
    expect(await (await post({ action: "credit", chargeId: "ch_1", walletNumber: "1234567890", note: "receipt sent" })).json()).toEqual({ ok: true, amountCents: 166 });
    const miss = await post({ action: "credit", chargeId: "ch_1", walletNumber: "1999999999", note: "receipt sent" });
    expect(miss.status).toBe(404);
    expect(s.audits).toContain("bank_transfer_credit_refused");
  });

  it("explains a Bachs refusal when fetching the number", async () => {
    const res = await post({ action: "account" });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/virtual_accounts:write/);
    expect(s.audits).toContain("bachs_virtual_account_refused");
  });
});
