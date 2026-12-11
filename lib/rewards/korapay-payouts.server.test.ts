import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/**
 * Korapay payouts (owner 2026-12-11: "withdrawals off Paystack / Flutterwave"). Every bank withdrawal leaves through
 * Korapay — whatever route an admin saved before — with the reference RECORDED before Korapay is called, the account
 * holder checked with Korapay first, and an unknown outcome holding the money. Paystack and Flutterwave are never asked.
 */
let db: FakeDb;
const W = "11111111-1111-4111-8111-111111111111";
const KREF = `frenz_kpd_${W.replace(/-/g, "")}`;
let storedRoute: unknown = "flutterwave";
let resolveName: () => Promise<string> = async () => "AMAKA OBI";
let disburse: (input: Record<string, unknown>) => Promise<{ status: string }> = async () => ({ status: "processing" });
const sent: Record<string, unknown>[] = [];
const seenAtSend: (string | null)[] = [];
const paystack = vi.fn(async () => ({ ok: true as const, status: "pending" }));
const flutterwave = vi.fn(async () => ({ status: "NEW", id: "9" }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const c = db.client() as unknown as Record<string, unknown>;
    return Object.assign(c, { auth: { admin: { getUserById: async () => ({ data: { user: { email: "amaka@example.test" } } }) } } });
  },
}));
vi.mock("@/lib/ai/character-replace/fx-rate-server", () => ({ marketRate: async () => ({ rate: { perUsd: 1500 }, source: "stored" }) }));
vi.mock("@/lib/landing/settings", () => ({ getLandingSettings: async () => ({ frenzRewards: { sub: { payoutProvider: storedRoute } }, frenzCoin: { payoutProvider: storedRoute } }) }));
vi.mock("@/lib/korapay/client", async (orig) => ({
  ...(await orig<typeof import("@/lib/korapay/client")>()),
  resolveKorapayAccount: () => resolveName(),
  createKorapayPayout: async (input: Record<string, unknown>) => {
    seenAtSend.push((db.tables.withdrawal_requests![0]!.payout_reference as string | null) ?? null);
    sent.push(input);
    return disburse(input);
  },
}));
vi.mock("@/lib/flutterwave/client", async (orig) => ({ ...(await orig<typeof import("@/lib/flutterwave/client")>()), createFlutterwaveTransfer: () => flutterwave() }));
vi.mock("./paystack-payouts", () => ({ PAYSTACK_METHOD: "paystack", payWithdrawalViaPaystack: () => paystack() }));
vi.mock("./withdrawals", () => ({
  resolveWithdrawal: async (i: { id: string; status: string; payoutReference?: string | null }) => {
    const row = db.tables.withdrawal_requests!.find((r) => r.id === i.id)!;
    row.status = i.status;
    if (i.payoutReference) row.payout_reference = i.payoutReference;
    return { ok: true };
  },
}));
process.env.KORAPAY_SECRET_KEY = "sk_test_0123456789abcdef";

const { payWithdrawal, sameAccountHolder } = await import("./flutterwave-payouts");
const { KorapayHttpError } = await import("@/lib/korapay/client");
const row = () => db.tables.withdrawal_requests![0]!;

beforeEach(() => {
  db = fakeDb({ withdrawal_requests: [{ id: W, user_id: "u", status: "pending", source: "sub", payout_method: "paystack", payout_reference: null, amount_usd_cents: 5000, payout_details: { bankCode: "058", accountNumber: "0123456789", accountName: "OBI AMAKA" }, updated_at: "2026-12-11T00:00:00Z" }] });
  storedRoute = "flutterwave";
  resolveName = async () => "AMAKA OBI";
  disburse = async () => ({ status: "processing" });
  sent.length = 0;
  seenAtSend.length = 0;
  paystack.mockClear();
  flutterwave.mockClear();
});

describe("Korapay payouts", () => {
  it("sends through Korapay in NGN with its reference RECORDED before the call; Paystack and Flutterwave untouched", async () => {
    expect(await payWithdrawal(W, null)).toMatchObject({ ok: true, provider: "korapay" });
    expect(seenAtSend).toEqual([KREF]);
    expect(sent[0]).toMatchObject({ reference: KREF, currency: "NGN", bankCode: "058", accountNumber: "0123456789", email: "amaka@example.test" });
    expect(row()).toMatchObject({ status: "processing", payout_reference: KREF });
    expect(paystack).not.toHaveBeenCalled();
    expect(flutterwave).not.toHaveBeenCalled();
  });

  it("🔴 whatever route was saved before (Paystack, Flutterwave, the backup pair, by country, junk) — Korapay, and only Korapay", async () => {
    for (const r of ["paystack", "flutterwave", "flutterwave_paystack_backup", "by_country", "something-old", null]) {
      db.tables.withdrawal_requests![0] = { ...row(), status: "pending", payout_reference: null };
      storedRoute = r;
      expect(await payWithdrawal(W, null), String(r)).toMatchObject({ ok: true, provider: "korapay" });
    }
    expect(paystack).not.toHaveBeenCalled();
    expect(flutterwave).not.toHaveBeenCalled();
  });

  it("Korapay pays immediately: completed", async () => {
    disburse = async () => ({ status: "success" });
    expect(await payWithdrawal(W, null)).toMatchObject({ ok: true, status: "success" });
    expect(row()).toMatchObject({ status: "completed", payout_reference: KREF });
  });

  it("a different account holder: nothing is recorded or sent", async () => {
    resolveName = async () => "SOMEONE ELSE";
    expect(await payWithdrawal(W, null)).toMatchObject({ ok: false, error: expect.stringContaining("different account holder") });
    expect(seenAtSend).toEqual([]);
    expect(row().payout_reference).toBeNull();
  });

  it("a 4xx on the payout: definite — the reference is taken back off and the withdrawal waits approved, money held", async () => {
    disburse = async () => {
      throw new KorapayHttpError("Insufficient funds in disbursement wallet", 400);
    };
    expect(await payWithdrawal(W, null)).toMatchObject({ ok: false, error: expect.stringContaining("Insufficient funds") });
    expect(row()).toMatchObject({ status: "approved", payout_reference: null });
    expect(paystack).not.toHaveBeenCalled();
  });

  it("a timeout / 5xx / the relay failing: UNKNOWN — held as processing with the Korapay reference, never a second rail", async () => {
    for (const e of [new KorapayHttpError("upstream", 502), new Error("The route to Korapay failed (504)"), Object.assign(new Error("aborted"), { name: "TimeoutError" })]) {
      db.tables.withdrawal_requests![0] = { ...row(), status: "pending", payout_reference: null };
      disburse = async () => {
        throw e;
      };
      expect(await payWithdrawal(W, null), e.message).toMatchObject({ ok: true, status: "unknown", provider: "korapay" });
      expect(row()).toMatchObject({ status: "processing", payout_reference: KREF });
    }
    expect(paystack).not.toHaveBeenCalled();
    expect(flutterwave).not.toHaveBeenCalled();
  });

  it("a reused reference is the idempotency working: never a second payout, the withdrawal stays held", async () => {
    disburse = async () => {
      throw new KorapayHttpError("Duplicate Transaction Reference. Please use a unique reference", 400);
    };
    expect(await payWithdrawal(W, null)).toMatchObject({ ok: true });
    expect(row()).toMatchObject({ status: "processing", payout_reference: KREF });
  });

  it("another rail's reference already on the row: nothing is sent (a transfer may exist there)", async () => {
    db.tables.withdrawal_requests![0] = { ...row(), status: "approved", payout_reference: "frenz_fwd_abc12345" };
    expect(await payWithdrawal(W, null)).toMatchObject({ ok: false, error: expect.stringContaining("Another payout") });
    expect(sent).toHaveLength(0);
  });

  it("Korapay not configured: refused, nothing recorded", async () => {
    const key = process.env.KORAPAY_SECRET_KEY;
    delete process.env.KORAPAY_SECRET_KEY;
    try {
      expect(await payWithdrawal(W, null)).toMatchObject({ ok: false, error: expect.stringContaining("Korapay isn't configured") });
    } finally {
      process.env.KORAPAY_SECRET_KEY = key;
    }
    expect(row().payout_reference).toBeNull();
    expect(sent).toHaveLength(0);
  });

  it("a crypto withdrawal is never a bank payout", async () => {
    db.tables.withdrawal_requests![0] = { ...row(), payout_method: "crypto" };
    expect(await payWithdrawal(W, null)).toMatchObject({ ok: false });
    expect(sent).toHaveLength(0);
  });

  it("account holder names match by words, not order or case", () => {
    expect(sameAccountHolder("AMAKA OBI", "Obi Amaka")).toBe(true);
    expect(sameAccountHolder("AMAKA CHIOMA OBI", "Obi Amaka")).toBe(true);
    expect(sameAccountHolder("JOHN DOE", "Obi Amaka")).toBe(false);
  });
});
