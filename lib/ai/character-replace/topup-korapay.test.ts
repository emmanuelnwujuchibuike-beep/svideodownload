import { beforeEach, describe, expect, it, vi } from "vitest";

import type { VerifiedCharge } from "@/lib/payments/charge";
import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/**
 * AI credit top-ups for members in Africa (owner 2026-12-11): Korapay, at the DOLLAR list price (Korapay converts it into
 * the member's currency). The real `beginCharacterReplaceTopup` over an in-memory database; Korapay's checkout and verify
 * are scripted (no network).
 *
 *   · the attempt row exists BEFORE Korapay is called, pinned to the dollar price;
 *   · a definite refusal closes it; an unknown outcome is held and resolved by reference before any new checkout;
 *   · Paystack and Flutterwave are never asked for a new checkout.
 */

let db: FakeDb;
let walletCurrency = "USD";
let kpCreate: (o: { reference: string }) => Promise<{ url: string; paymentCurrency: string }>;
let kpVerify: (ref: string) => Promise<VerifiedCharge>;
const order: string[] = [];
const sent: Record<string, unknown>[] = [];
const retired = vi.fn(async () => "https://retired.example/never");

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/landing/settings", async () => {
  const { normalizeAiWalletConfig } = await import("@/lib/ai/credits/wallet-config");
  return { getLandingSettings: async () => ({ frenzAiCurrency: walletCurrency, frenzAiPlans: { credits: { centsPerCredit: 10 }, wallet: normalizeAiWalletConfig(null) }, frenzAiCharacterReplace: { recharge: { checkoutCurrency: "NGN" } } }) };
});
vi.mock("@/lib/bachs/client", async (orig) => ({
  ...(await orig<typeof import("@/lib/bachs/client")>()),
  createBachsCheckout: (o: { reference: string } & Record<string, unknown>) => {
    order.push(`korapay:${db.tables.ai_topup_attempts?.some((r) => r.reference === o.reference) ? "row-first" : "NO-ROW"}`);
    sent.push(o);
    return kpCreate(o);
  },
  verifyBachsByReference: (ref: string) => kpVerify(ref),
}));
vi.mock("@/lib/paystack/paystack", async (orig) => ({ ...(await orig<typeof import("@/lib/paystack/paystack")>()), paystackEnabled: async () => true, initializeAiTopup: () => retired() }));
vi.mock("@/lib/flutterwave/client", async (orig) => ({ ...(await orig<typeof import("@/lib/flutterwave/client")>()), createFlutterwaveCheckout: () => retired() }));
vi.mock("@/lib/ai/character-replace/recharge-server", () => ({ creditVerifiedCharacterReplaceRecharge: vi.fn(async () => ({ balanceAfterCents: 0, credits: 0, bonusCredits: 0 })), announceCharacterReplaceRecharge: async () => {} }));
vi.mock("@/lib/ai/wallet/paystack-settle", () => ({ settleUnpaidTopup: async () => {} }));
vi.mock("@/lib/ai/character-replace/fx-rate-server", () => ({ resolveCheckoutRate: async () => ({ minorPerUsd: 160_000, marketPerUsd: 1600, markupPercent: 0, source: "live", fetchedAt: null, provider: "test" }) }));
process.env.BACHS_SECRET_KEY = "sk_test_0123456789abcdef";
process.env.BACHS_WEBHOOK_SECRET = "whsec_test_0123456789";
// the dollar rail (KORAPAY_CURRENCY=USD); the naira default is covered in lib/korapay/korapay.test.ts and topup-korapay.test.ts
process.env.KORAPAY_CURRENCY = "USD";

const { beginCharacterReplaceTopup } = await import("./topup-server");
const { BachsHttpError } = await import("@/lib/bachs/client");

const USER = "11111111-1111-4111-8111-111111111111";
const start = (over: Partial<Parameters<typeof beginCharacterReplaceTopup>[0]> = {}) => beginCharacterReplaceTopup({ userId: USER, email: "a@b.co", packId: "pack_100", returnTo: "/ai/usage", africaCountry: "GH", ...over });
const rows = () => db.tables.ai_topup_attempts ?? [];
const timeout = () => Object.assign(new Error("aborted"), { name: "TimeoutError" });

beforeEach(() => {
  db = fakeDb({ ai_topup_attempts: [] });
  db.unique.ai_topup_attempts = [["reference"]];
  walletCurrency = "USD";
  order.length = 0;
  sent.length = 0;
  retired.mockClear();
  kpCreate = async (o) => ({ url: `https://checkout.korapay.com/${o.reference}`, paymentCurrency: "GHS" });
  kpVerify = async () => {
    throw new Error("not scripted");
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("AI credit top-up — Korapay (Africa)", () => {
  it("the attempt row is written BEFORE Korapay is called, at the exact dollar price; our reference rides on the return URL", async () => {
    const r = await start();
    expect(r).toMatchObject({ ok: true, url: expect.stringMatching(/^https:\/\/checkout\.korapay\.com\//), provider: "bachs" });
    expect(order).toEqual(["korapay:row-first"]);
    const [row] = rows();
    expect(String(row!.reference)).toMatch(/^frenz_cr_topup_bx_/);
    expect(row).toMatchObject({ user_id: USER, provider: "bachs", currency: "USD", provider_currency: "USD", status: "pending", checkout_url: expect.stringContaining("checkout.korapay.com") });
    expect(row!.provider_amount).toBe(row!.amount_cents);
    expect(sent[0]).toMatchObject({ reference: row!.reference, charge: { currency: "USD", amountMinor: row!.amount_cents } });
    // Korapay's docs don't promise to append the reference on return — so it is ours, in the URL we give
    expect(String(sent[0]!.successUrl)).toContain(`reference=${row!.reference}`);
    expect(retired).not.toHaveBeenCalled();
  });

  it("a DEFINITE Korapay refusal (4xx): the attempt is closed as failed, 503 (never 502)", async () => {
    kpCreate = async () => {
      throw new BachsHttpError("Invalid currency", 400);
    };
    expect(await start()).toMatchObject({ ok: false, status: 503 });
    expect(rows()[0]).toMatchObject({ status: "failed" });
  });

  it("🔴 an UNKNOWN outcome (timeout / 5xx): held for verification; the next tap opens NOTHING while Korapay may have it", async () => {
    kpCreate = async () => {
      throw timeout();
    };
    expect(await start()).toMatchObject({ ok: false, status: 503 });
    expect(rows()[0]).toMatchObject({ status: "verification_required" });
    kpVerify = async (ref) => ({ provider: "bachs", reference: ref, externalId: null, status: "pending", amountMinor: null, currency: null, channel: null, paidAt: null, reason: null });
    kpCreate = async (o) => ({ url: `https://checkout.korapay.com/${o.reference}`, paymentCurrency: "GHS" });
    expect(await start()).toMatchObject({ ok: false, status: 409 });
    expect(order).toHaveLength(1);
    expect(retired).not.toHaveBeenCalled();
  });

  it("a held attempt Korapay has never heard of (no link was handed out) is released, then a new checkout opens", async () => {
    kpCreate = async () => {
      throw new BachsHttpError("upstream", 503);
    };
    await start();
    kpVerify = async (ref) => ({ provider: "bachs", reference: ref, externalId: null, status: "not_found", amountMinor: null, currency: null, channel: null, paidAt: null, reason: null });
    kpCreate = async (o) => ({ url: `https://checkout.korapay.com/${o.reference}`, paymentCurrency: "GHS" });
    expect(await start()).toMatchObject({ ok: true });
    expect(rows().map((r) => r.status).sort()).toEqual(["failed", "pending"]);
  });

  it("an attempt row that can't be written stops the checkout before Korapay is called", async () => {
    db.failOn.ai_topup_attempts = "connection reset";
    expect(await start()).toMatchObject({ ok: false, status: 503 });
    expect(order).toEqual([]);
  });

  it("nothing from the browser decides the price: a forged credit count is refused by the offer", async () => {
    expect(await start({ packId: undefined, credits: 7 })).toMatchObject({ ok: false, status: 400 });
    expect(order).toEqual([]);
  });

  it("a wallet priced in another currency has no dollar price to charge: refused, nothing opened", async () => {
    walletCurrency = "NGN";
    expect(await start()).toMatchObject({ ok: false, status: 503 });
    expect(order).toEqual([]);
  });

  it("naira for a Nigerian member (the default, owner 2026-12-11): the row pins the NAIRA amount and the rate, the checkout charges exactly that, the credits stay the dollar pack", async () => {
    process.env.KORAPAY_CURRENCY = "NGN";
    try {
      const r = await start({ africaCountry: "NG" });
      expect(r).toMatchObject({ ok: true });
      const [row] = rows();
      expect(row).toMatchObject({ provider: "bachs", currency: "USD", provider_currency: "NGN", fx_minor_per_usd: 160_000 });
      expect(row!.provider_amount).toBe(Number(row!.amount_cents) * 1600);
      expect(sent[0]).toMatchObject({ charge: { currency: "NGN", amountMinor: row!.provider_amount } });
    } finally {
      process.env.KORAPAY_CURRENCY = "USD";
    }
  });

  it("Korapay not configured: refused, nothing written or opened", async () => {
    const key = process.env.BACHS_SECRET_KEY;
    delete process.env.BACHS_SECRET_KEY;
    try {
      expect(await start()).toMatchObject({ ok: false, status: 503 });
    } finally {
      process.env.BACHS_SECRET_KEY = key;
    }
    expect(rows()).toHaveLength(0);
    expect(order).toEqual([]);
  });
});
