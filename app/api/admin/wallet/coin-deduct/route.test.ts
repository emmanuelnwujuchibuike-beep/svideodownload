import { beforeEach, describe, expect, it, vi } from "vitest";

const deduct = vi.fn();
const audit = vi.fn();
let gate: { ok: true; user: { id: string } } | { ok: false; response: Response };
let admin: { id: string } | null = null;

/** The few tables the lookup reads: every filter is applied, so a wrong column finds nobody. */
const TABLES: Record<string, Record<string, unknown>[]> = {
  admin_coin_deductions: [],
  wallet_accounts: [{ user_id: "u-ada", account_number: "1234567890" }, { user_id: "u-num", account_number: "5555555555" }],
  profiles: [{ id: "u-ada", handle: "ada_shop", display_name: "Ada" }, { id: "u-num", handle: "1234567890", display_name: "Digits" }, { id: "u-nowallet", handle: "no_wallet", display_name: "None" }],
  ai_product_balances: [{ user_id: "u-ada", product: "frenz_coin", balance_cents: 900, pending_cents: 200 }],
};
const from = (table: string) => {
  let rows = TABLES[table] ?? [];
  const q = {
    select: () => q,
    order: () => q,
    limit: () => Promise.resolve({ data: rows }),
    eq: (col: string, val: unknown) => {
      rows = rows.filter((r) => r[col] === val);
      return q;
    },
    maybeSingle: () => Promise.resolve({ data: rows[0] ?? null }),
  };
  return q;
};

vi.mock("@/lib/admin/financial-gate", () => ({ requireFinancialAdmin: async () => gate, auditAdminAction: (...a: unknown[]) => audit(...a) }));
vi.mock("@/lib/admin/guard", () => ({ getAdminUser: async () => admin }));
vi.mock("@/lib/admin/lock", () => ({ deductCoinWallet: (...a: unknown[]) => deduct(...a) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));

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

});

describe("GET /api/admin/wallet/coin-deduct: find a member by username or wallet number", () => {
  const find = async (who: string) => {
    const res = await GET(new Request(`http://x/api/admin/wallet/coin-deduct?who=${encodeURIComponent(who)}`));
    return ((await res.json()) as { recipient: { name: string; accountNumber: string; availableCents: number; balanceCents: number } | null }).recipient;
  };

  beforeEach(() => {
    admin = { id: "admin-1" };
  });

  it("the lookup is admin only", async () => {
    admin = null;
    expect((await GET(new Request("http://x/api/admin/wallet/coin-deduct?who=ada_shop"))).status).toBe(404);
  });

  it("a username shows the member, their wallet number and what is available", async () => {
    expect(await find("ada_shop")).toMatchObject({ name: "Ada", accountNumber: "1234567890", balanceCents: 900, availableCents: 700 });
  });

  it("with an @ or capitals it is the same person", async () => {
    expect((await find("@Ada_Shop"))?.accountNumber).toBe("1234567890");
  });

  it("a wallet number still works, and wins over a username made of the same digits", async () => {
    expect((await find("1234567890"))?.name).toBe("Ada");
    expect((await find("5555555555"))?.name).toBe("Digits");
  });

  it("nobody is found for an unknown name, a member with no wallet, or a malformed search (teeth)", async () => {
    expect(await find("nobody_here")).toBeNull();
    expect(await find("no_wallet")).toBeNull();
    expect(await find("a;b")).toBeNull();
    expect(await find("")).toBeNull();
  });
});
