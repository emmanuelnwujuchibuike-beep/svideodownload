import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/**
 * Frenz Coin closeout — a coin withdrawal through the REAL Flutterwave payout rail (lib/rewards/flutterwave-payouts.ts)
 * and the REAL payout quote (lib/rewards/payout-quote.ts). Scripted: Flutterwave (no network), the market rate, and
 * record_coin_payout_quote modelled as 0283 writes it (once; a second call answers the first).
 * Pinned: no approved naira rate → nothing is approved, recorded or sent; the amount is the NET ($94 of a $100 gross)
 * at the approved rate; it is recorded before the transfer and a retry pays the recorded amount; AI-credit / SUB
 * payouts are worked out exactly as before.
 */
let db: FakeDb;
const W = "11111111-1111-4111-8111-111111111111";
let source: "none" | "fixed" | "market" = "none";
let fixedMinor: number | null = null;
let coinRail: "flutterwave" | "paystack" | "flutterwave_paystack_backup" | "by_country" = "by_country";
// the account holder Flutterwave reads for the bank details (a different name = a DEFINITE refusal: nothing is sent)
let fwName = "ADA OBI";
let perUsd = 1500;
const sent: number[] = [];

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/ai/character-replace/fx-rate-server", () => ({ marketRate: async () => ({ rate: { perUsd }, source: "stored" }) }));
vi.mock("@/lib/landing/settings", () => ({
  getLandingSettings: async () => ({ frenzRewards: { sub: { payoutProvider: "flutterwave" } }, frenzCoin: { payoutProvider: coinRail, withdrawals: { payoutRateSource: source, payoutMinorPerUsd: fixedMinor } } }),
}));
vi.mock("@/lib/flutterwave/config", () => ({ getFlutterwaveConfig: async () => ({ secretKey: "FLWSECK_TEST-x" }) }));
vi.mock("@/lib/flutterwave/client", async (orig) => ({
  ...(await orig<typeof import("@/lib/flutterwave/client")>()),
  resolveFlutterwaveAccount: async () => fwName,
  createFlutterwaveTransfer: async (i: { amountMinor: number }) => (sent.push(i.amountMinor), { status: "NEW", id: "9" }),
}));
// 2026-12-11: the one rail that sends — scripted here; its own rules are in korapay-payouts.server.test.ts
const korapay = vi.fn(async (_id: string, _admin: string | null): Promise<{ ok: true; status: string } | { ok: false; error: string }> => ({ ok: true, status: "processing" }));
vi.mock("./korapay-payouts", () => ({ payWithdrawalViaKorapay: (id: string, admin: string | null) => korapay(id, admin) }));
vi.mock("./paystack-payouts", () => ({ PAYSTACK_METHOD: "paystack", payWithdrawalViaPaystack: vi.fn(async () => ({ ok: false, error: "not used" })) }));
vi.mock("./withdrawals", () => ({
  resolveWithdrawal: async (i: { id: string; status: string; payoutReference?: string | null }) => {
    const row = db.tables.withdrawal_requests!.find((r) => r.id === i.id)!;
    row.status = i.status;
    if (i.payoutReference) row.payout_reference = i.payoutReference;
    return { ok: true };
  },
}));

// the quote is proven on the Flutterwave rail itself; which rail a coin payout takes is pinned at the end (2026-10-27)
const { payWithdrawal, payWithdrawalViaFlutterwave } = await import("./flutterwave-payouts");
const { payWithdrawalViaPaystack } = await import("./paystack-payouts");
const { payoutQuote } = await import("./payout-quote");
const row = () => db.tables.withdrawal_requests![0]!;
const coinRow = (over: Record<string, unknown> = {}) => ({ id: W, user_id: "u", source: "coin", status: "pending", payout_method: "paystack", payout_reference: null, gross_cents: 10_000, fee_cents: 600, net_cents: 9_400, amount_usd_cents: 9_400, payout_currency: null, payout_minor: null, payout_fx: null, payout_details: { bankCode: "058", accountNumber: "0123456789", accountName: "ADA OBI" }, updated_at: "2026-10-25T00:00:00Z", ...over });

beforeEach(() => {
  db = fakeDb({ withdrawal_requests: [coinRow()] });
  source = "none";
  fixedMinor = null;
  perUsd = 1500;
  fwName = "ADA OBI";
  sent.length = 0;
  // 0283 record_coin_payout_quote: written once; a second call answers what was recorded
  db.rpc.record_coin_payout_quote = vi.fn((a: Record<string, unknown>) => {
    const r = row();
    if (r.payout_minor) return { data: { ok: true, existing: true, payout_minor: r.payout_minor, payout_currency: r.payout_currency, payout_fx: r.payout_fx }, error: null };
    Object.assign(r, { payout_minor: a.p_minor, payout_currency: a.p_currency, payout_fx: a.p_fx });
    return { data: { ok: true, existing: false, payout_minor: a.p_minor, payout_currency: a.p_currency, payout_fx: a.p_fx }, error: null };
  });
});

describe("a Frenz Coin payout", () => {
  it("🔴 no approved naira rate (the default): refused — nothing approved, recorded or sent", async () => {
    const out = await payWithdrawalViaFlutterwave(W, "admin-1");
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toMatch(/approved naira rate/);
    expect(row().status).toBe("pending");
    expect(row().payout_reference).toBeNull();
    expect(db.rpc.record_coin_payout_quote).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });
  it("market rate: the NET ($94 of $100) at the live rate, no markup, recorded BEFORE the transfer", async () => {
    source = "market";
    const out = await payWithdrawalViaFlutterwave(W, "admin-1");
    expect(out.ok).toBe(true);
    expect(sent).toEqual([9_400 * 1500]);
    expect(row()).toMatchObject({ payout_minor: 14_100_000, payout_currency: "NGN", status: "processing", payout_reference: expect.stringMatching(/^frenz_fwd_/) });
    expect(row().payout_fx).toMatchObject({ source: "market", perUsd: 1500, netCents: 9_400 });
  });
  it("a retried payout pays the RECORDED amount even after the rate moved", async () => {
    source = "market";
    db.tables.withdrawal_requests = [coinRow({ status: "approved", payout_minor: 14_100_000, payout_currency: "NGN", payout_fx: { source: "market", perUsd: 1500 } })];
    perUsd = 2000;
    await payWithdrawalViaFlutterwave(W, "admin-1");
    expect(sent).toEqual([14_100_000]);
  });
  it("fixed rate: floor(net × minor-per-USD / 100) — the same rule as the database", async () => {
    source = "fixed";
    fixedMinor = 150_050; // ₦1,500.50 per USD
    const q = await payoutQuote(coinRow());
    expect(q).toMatchObject({ ok: true, kobo: Math.floor((9_400 * 150_050) / 100) });
  });
  it("fixed rate with no rate set: refused", async () => {
    source = "fixed";
    expect(await payoutQuote(coinRow())).toMatchObject({ ok: false });
    expect(sent).toEqual([]);
  });
  it("the quote cannot be recorded: nothing is sent", async () => {
    source = "market";
    db.rpc.record_coin_payout_quote = vi.fn(() => ({ data: { ok: false, reason: "not_quotable" }, error: null }));
    const out = await payWithdrawalViaFlutterwave(W, "admin-1");
    expect(out.ok).toBe(false);
    expect(sent).toEqual([]);
  });
  it("AI-credit / SUB payouts are worked out exactly as before (live rate, never recorded through the coin quote)", async () => {
    const q = await payoutQuote({ id: W, source: "sub", amount_usd_cents: 5_000 });
    expect(q).toMatchObject({ ok: true, kobo: 5_000 * 1500 });
    const c = await payoutQuote({ id: W, source: "credits", amount_usd_cents: 1_234 });
    expect(c).toMatchObject({ ok: true, kobo: 1_234 * 1500 });
    expect(db.rpc.record_coin_payout_quote).not.toHaveBeenCalled();
  });
});

/*
  Owner, 2026-12-11: "withdrawals off Paystack / Flutterwave". Every bank withdrawal — Frenz Coin or Exclusive, whatever
  the bank's country and whatever route an admin saved before — leaves through Korapay (lib/rewards/korapay-payouts.ts,
  tested in korapay-payouts.server.test.ts). Paystack and Flutterwave are never asked to send.
*/
describe("which rail pays a withdrawal", () => {
  beforeEach(() => {
    source = "market";
    vi.mocked(payWithdrawalViaPaystack).mockClear();
    korapay.mockClear();
  });
  it("🔴 every saved route and every bank country: Korapay — Paystack and Flutterwave never send", async () => {
    for (const rail of ["by_country", "flutterwave", "paystack", "flutterwave_paystack_backup"]) {
      coinRail = rail as typeof coinRail;
      for (const country of [undefined, "NG", "GH", "za", "KE", "US"]) {
        db.tables.withdrawal_requests = [coinRow(country ? { payout_details: { bankCode: "058", accountNumber: "0123456789", accountName: "ADA OBI", country } } : {})];
        expect(await payWithdrawal(W, "admin-1"), `${rail} ${country}`).toMatchObject({ ok: true, provider: "korapay" });
      }
    }
    expect(korapay).toHaveBeenCalledTimes(24);
    expect(korapay).toHaveBeenCalledWith(W, "admin-1");
    expect(payWithdrawalViaPaystack).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });
  it("an Exclusive (SUB) withdrawal too", async () => {
    db.tables.withdrawal_requests = [coinRow({ source: "sub" })];
    expect(await payWithdrawal(W, "admin-1")).toMatchObject({ ok: true, provider: "korapay" });
    expect(sent).toEqual([]);
  });
  it("Korapay's refusal is returned as it is — never handed to another rail", async () => {
    korapay.mockResolvedValueOnce({ ok: false, error: "Korapay didn't send it: Insufficient funds in disbursement wallet" });
    expect(await payWithdrawal(W, "admin-1")).toEqual({ ok: false, error: "Korapay didn't send it: Insufficient funds in disbursement wallet" });
    expect(payWithdrawalViaPaystack).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });
});
