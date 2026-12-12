import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { VerifiedCharge } from "@/lib/payments/charge";
import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";
import { scriptOpenCheckoutGuard } from "@/lib/testing/open-checkout-guard";

/**
 * How a checkout start answers — the REAL startSubCheckout / startVerificationCheckout over an in-memory database, with
 * Korapay's checkout scripted (no network). Owner 2026-12-11: Korapay is the one hosted checkout (members in Africa);
 * Paystack and Flutterwave take no new payments, but their rows still in flight are resolved before a new checkout.
 *
 *   · 503, never 502 (Cloudflare replaces an origin 502 with its own HTML page);
 *   · a DEFINITE refusal closes the purchase; an UNKNOWN outcome keeps it initiated, resolved by its reference — and no
 *     second checkout opens while it might exist (the 0276 guard, then the held-row check);
 *   · a checkout that opens hands back the hosted link.
 */

let db: FakeDb;
let kpCreate: (o: { reference: string }) => Promise<{ url: string; paymentCurrency: string }>;
const kpCalls: string[] = [];
let kpVerify: (ref: string) => Promise<VerifiedCharge>;
let psVerify: (ref: string) => Promise<Record<string, unknown>>;
const psVerifyCalls: string[] = [];
const psCalls: string[] = [];

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void fn }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/landing/settings", async () => {
  const { SUB_DEFAULTS } = await import("@/lib/rewards/config");
  const { normalizeAiWalletConfig } = await import("@/lib/ai/credits/wallet-config");
  return { getLandingSettings: async () => ({ frenzRewards: { sub: SUB_DEFAULTS }, frenzAiPlans: { wallet: normalizeAiWalletConfig(null) }, frenzAiCharacterReplace: { recharge: { checkoutCurrency: "NGN" } } }) };
});
vi.mock("@/lib/ai/character-replace/fx-rate-server", () => ({ resolveCheckoutRate: async () => ({ minorPerUsd: 160_000 }) }));
vi.mock("@/lib/bachs/client", async (orig) => ({
  ...(await orig<typeof import("@/lib/bachs/client")>()),
  createBachsCheckout: (o: { reference: string }) => (kpCalls.push(o.reference), kpCreate(o)),
  verifyBachsByReference: (ref: string) => kpVerify(ref),
}));
// the retired rails: any NEW checkout on them is a failure of this test (psCalls); their verify still answers old rows
vi.mock("@/lib/paystack/paystack", async (orig) => {
  const open = (o: { reference: string }) => (psCalls.push(o.reference), Promise.resolve(`https://checkout.paystack.com/${o.reference}`));
  return { ...(await orig<typeof import("@/lib/paystack/paystack")>()), paystackEnabled: async () => true, initializeSubCheckout: open, initializeVerificationCheckout: open, verifyTransaction: (ref: string) => (psVerifyCalls.push(ref), psVerify(ref)) };
});
vi.mock("@/lib/sub/notify", () => ({ notifySubscribed: vi.fn() }));
vi.mock("@/lib/sub/payout-account", () => ({ autoWithdrawSub: vi.fn() }));
process.env.BACHS_SECRET_KEY = "sk_test_0123456789abcdef";
process.env.BACHS_WEBHOOK_SECRET = "whsec_test_0123456789";
// the dollar rail (KORAPAY_CURRENCY=USD); the naira default is covered in lib/korapay/korapay.test.ts and topup-korapay.test.ts
process.env.KORAPAY_CURRENCY = "USD";

const { startSubCheckout } = await import("@/lib/sub/server");
const { startVerificationCheckout } = await import("@/lib/social/paid-verification");
const { BachsHttpError } = await import("@/lib/bachs/client");
const { PaystackHttpError, PaystackNotConfiguredError } = await import("@/lib/paystack/paystack");
const { resolveUncertainAttempt } = await import("@/lib/ads-platform/payment-server");

const C = "00000000-0000-4000-8000-000000000001";
const S = "00000000-0000-4000-8000-000000000002";
const timeout = () => Object.assign(new Error("aborted"), { name: "TimeoutError" });
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const STILL = { ok: false, status: 409, error: "Your last payment is still being confirmed. Try again in a few minutes." };
const KP = /^https:\/\/checkout\.korapay\.com\//;

const flows = [
  { name: "SUB", table: "sub_purchases", start: () => startSubCheckout({ subscriberId: S, email: "a@b.co", creatorId: C, returnPath: "/account/subscriptions", africaCountry: "GH" }) },
  { name: "paid verification", table: "verification_purchases", start: () => startVerificationCheckout({ userId: S, email: "a@b.co", africaCountry: "GH" }) },
] as const;

beforeEach(() => {
  db = fakeDb({
    profiles: [
      { id: C, handle: "amaka", is_suspended: false, is_hidden: false },
      { id: S, is_suspended: false, is_verified: false },
    ],
    creator_membership_settings: [{ creator_id: C, sub_price_cents: 1000, sub_active: true, setup_step: 4, setup_completed_at: ago(100), open: false, welcome: null, promo_dismissed_at: null }],
    creator_memberships: [],
    blocks: [],
    settings: [{ key: "paid_verification", value: { enabled: true, priceCents: 500, periodDays: 30 } }],
    sub_purchases: [],
    verification_purchases: [],
  });
  // what Postgres fills in: a new purchase is `initiated`
  db.defaults = { sub_purchases: { status: "initiated" }, verification_purchases: { status: "initiated" } };
  scriptOpenCheckoutGuard(db);
  kpCalls.length = 0;
  psCalls.length = 0;
  psVerifyCalls.length = 0;
  kpCreate = async (o) => ({ url: `https://checkout.korapay.com/${o.reference}`, paymentCurrency: "NGN" });
  kpVerify = async () => {
    throw new Error("verify not scripted");
  };
  psVerify = async () => {
    throw new Error("verify not scripted");
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe.each(flows)("$name — checkout start statuses (Korapay)", ({ table, start }) => {
  const rows = () => db.tables[table] ?? [];

  it("a checkout that opens: the Korapay link, not reused; the row pins the DOLLAR price and the rail", async () => {
    expect(await start()).toMatchObject({ ok: true, url: expect.stringMatching(KP), reused: false });
    expect(rows()[0]).toMatchObject({ provider: "bachs", charged_currency: "USD", status: "initiated" });
    expect(String(rows()[0]!.reference)).toMatch(/_bx_/);
    expect(kpCalls).toEqual([rows()[0]!.reference]);
    expect(psCalls).toEqual([]);
  });

  it("a DEFINITE Korapay refusal (4xx) answers 503 (not 502) with a safe message; the purchase is closed", async () => {
    kpCreate = async () => {
      throw new BachsHttpError("Invalid key", 401);
    };
    expect(await start()).toEqual({ ok: false, status: 503, error: expect.stringMatching(/couldn't open the payment/i) });
    expect(rows()[0]).toMatchObject({ status: "failed" });
  });

  it("🔴 an UNKNOWN Korapay outcome (timeout, 5xx, a page that isn't JSON) answers 503, says it couldn't confirm, and stays initiated", async () => {
    for (const e of [timeout(), new BachsHttpError("upstream", 502), new SyntaxError("Unexpected token <")]) {
      db.tables[table] = [];
      kpCreate = async () => {
        throw e;
      };
      expect(await start(), e.message).toMatchObject({ ok: false, status: 503, error: expect.stringMatching(/couldn't confirm the payment page opened/i) });
      expect(rows()[0]).toMatchObject({ status: "initiated" });
    }
    expect(psCalls).toEqual([]);
  });

  it("🔴 a second tap right after an unknown outcome opens NO second checkout (the first may exist at Korapay)", async () => {
    kpCreate = async () => {
      throw timeout();
    };
    await start();
    kpCreate = async (o) => ({ url: `https://checkout.korapay.com/${o.reference}`, paymentCurrency: "NGN" });
    for (let i = 0; i < 3; i++) expect(await start()).toEqual(STILL);
    expect(kpCalls).toHaveLength(1);
    expect(rows()).toHaveLength(1);
  });

  it("Korapay not configured: 503 and nothing is created", async () => {
    const key = process.env.BACHS_SECRET_KEY;
    delete process.env.BACHS_SECRET_KEY;
    try {
      expect(await start()).toMatchObject({ ok: false, status: 503 });
    } finally {
      process.env.BACHS_SECRET_KEY = key;
    }
    expect(rows()).toHaveLength(0);
    expect(kpCalls).toEqual([]);
  });
});

/**
 * Simultaneous FIRST requests (no rows yet: both pass the app's own read). 0276's begin_* functions (modelled here; the SQL
 * runs in supabase/tests/open_checkout_guard.pg.mjs) let exactly one insert; the other is handed "being confirmed".
 */
describe.each(flows)("$name — simultaneous requests (0276 guard)", ({ table, start }) => {
  it("two requests at once: ONE purchase row, ONE Korapay checkout; the other is told it is being confirmed", async () => {
    const results = await Promise.all([start(), start()]);
    expect(db.tables[table]).toHaveLength(1);
    expect(kpCalls).toHaveLength(1);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual(STILL);
  });

  it("a burst of eight: still one row and one checkout", async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => start()));
    expect(db.tables[table]).toHaveLength(1);
    expect(kpCalls).toHaveLength(1);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it("an ambiguous Korapay outcome under a burst: one checkout attempt, the row held, nobody retried", async () => {
    kpCreate = async () => {
      throw timeout();
    };
    const results = await Promise.all([start(), start(), start()]);
    expect(kpCalls).toHaveLength(1);
    expect(db.tables[table]).toHaveLength(1);
    expect(db.tables[table]![0]).toMatchObject({ status: "initiated" });
    expect(results.every((r) => !r.ok)).toBe(true);
  });

  it("the guard's conflict hands back the open link (no second checkout) when the first already has one", async () => {
    await start();
    const url = db.tables[table]![0]!.checkout_url;
    db.tables[table]![0]!.created_at = ago(1);
    const rpc = (db.rpc as Record<string, (a: Record<string, unknown>) => unknown>)[table === "sub_purchases" ? "begin_sub_purchase" : "begin_verification_purchase"]!;
    const r = (await rpc(table === "sub_purchases" ? { p_subscriber: S, p_creator: C } : { p_user: S })) as { data: Record<string, unknown> };
    expect(r.data).toMatchObject({ ok: false, reason: "open", checkout_url: url });
    expect(kpCalls).toHaveLength(1);
  });

  it("an unexpected database error from the guard opens NOTHING (500)", async () => {
    const name = table === "sub_purchases" ? "begin_sub_purchase" : "begin_verification_purchase";
    db.rpc[name] = () => ({ data: null, error: { message: "canceling statement due to statement timeout" } });
    expect(await start()).toMatchObject({ ok: false, status: 500 });
    expect(kpCalls).toEqual([]);
  });

  it("a legitimate later purchase still works once the earlier one is resolved (paid / failed)", async () => {
    for (const status of ["paid", "failed"]) {
      // a paid verification carries its period end (no expires_at would be a lifetime tick, which is refused by design)
      db.tables[table] = [{ reference: `x_${status}`, subscriber_id: S, creator_id: C, user_id: S, status, created_at: ago(2), checkout_url: "https://checkout.korapay.com/old", expires_at: new Date(Date.now() + 86_400_000).toISOString() }];
      kpCalls.length = 0;
      expect(await start()).toMatchObject({ ok: true, reused: false });
      expect(kpCalls).toHaveLength(1);
    }
  });
});

/**
 * A Paystack SUB checkout from before 2026-12-11 whose creation outcome was unknown is still HELD and resolved by its
 * reference with PAYSTACK before any new checkout for the pair — the new one, when allowed, is Korapay.
 */
describe("SUB: a held Paystack checkout from before the switch still blocks a second one", () => {
  const start = flows[0].start;
  const HELD = `frenz_sub_${"cd".repeat(16)}`;
  const held = (minutesOld: number, over: Record<string, unknown> = {}) => ({ id: "h1", reference: HELD, subscriber_id: S, creator_id: C, provider: "paystack", status: "initiated", checkout_url: null, created_at: ago(minutesOld), charged_minor: 1_760_000, charged_currency: "NGN", failure_source: null, ...over });
  const row = (ref: string) => db.tables.sub_purchases!.find((r) => r.reference === ref);

  it("past the grace, Paystack's own 'reference not found' closes it as never created, and a KORAPAY checkout opens", async () => {
    db.tables.sub_purchases = [held(5)];
    psVerify = async () => {
      throw new PaystackHttpError("Transaction reference not found", 400);
    };
    expect(await start()).toMatchObject({ ok: true, url: expect.stringMatching(KP), reused: false });
    expect(row(HELD)).toMatchObject({ status: "failed", failure_source: "init_refused" });
    expect(kpCalls).toHaveLength(1);
    expect(psCalls).toEqual([]);
  });

  it("past the grace, a Paystack 5xx, a timeout or a missing key while asking keeps it HELD — nothing is closed, nothing new opens", async () => {
    db.tables.sub_purchases = [held(5)];
    for (const e of [new PaystackHttpError("upstream", 502), timeout(), new PaystackNotConfiguredError()]) {
      psVerify = async () => {
        throw e;
      };
      expect(await start()).toEqual(STILL);
    }
    expect(row(HELD)).toMatchObject({ status: "initiated" });
    expect(kpCalls).toEqual([]);
  });

  it("a held checkout Paystack shows PAID settles through the existing settle and tells the member — no new checkout", async () => {
    db.tables.sub_purchases = [held(5)];
    const settle = vi.fn(() => ({ data: { ok: true }, error: null }));
    db.rpc.settle_sub_purchase = settle;
    psVerify = async () => ({ status: "success", amount: 1_760_000, currency: "NGN", id: 7, metadata: { purpose: "frenz_sub" } });
    expect(await start()).toEqual({ ok: false, status: 409, error: "Your payment went through — your subscription is active." });
    expect(settle).toHaveBeenCalledWith(expect.objectContaining({ p_reference: HELD }));
    expect(kpCalls).toEqual([]);
  });
});

describe("Part 4.2 — ads: a held Paystack attempt is released only on Paystack's own 4xx", () => {
  const attempt = { reference: "frenz_ad_00000000-0000-4000-8000-000000000009", provider: "paystack", status: "verification_required", checkout_url: null } as unknown as Parameters<typeof resolveUncertainAttempt>[1];
  const released: unknown[] = [];
  beforeEach(() => {
    released.length = 0;
    db.rpc.ad_payment_release = (args) => (released.push(args), { data: { ok: true }, error: null });
  });

  it("'reference not found' (4xx) → released as never created", async () => {
    psVerify = async () => {
      throw new PaystackHttpError("Transaction reference not found", 400);
    };
    expect(await resolveUncertainAttempt(db.client() as never, attempt)).toEqual({ kind: "refused", code: "released", status: 409 });
    expect(released).toEqual([expect.objectContaining({ p_status: "failed" })]);
  });

  it("🔴 a Paystack 5xx, a timeout or a missing key is NOT proof it was never created → still verifying, nothing released", async () => {
    for (const e of [new PaystackHttpError("upstream", 500), timeout(), new PaystackNotConfiguredError()]) {
      psVerify = async () => {
        throw e;
      };
      expect(await resolveUncertainAttempt(db.client() as never, attempt)).toEqual({ kind: "verifying", reference: attempt.reference });
    }
    expect(released).toEqual([]);
  });
});

describe("the four checkout-start servers never answer 502 (teeth)", () => {
  const FILES = ["lib/sub/server.ts", "lib/social/paid-verification.ts", "lib/ai/character-replace/topup-server.ts", "lib/ads-platform/payment-server.ts"];
  const answers502 = (src: string) => /status:\s*502\b/.test(src);

  it.each(FILES)("%s", (file) => {
    expect(answers502(readFileSync(join(process.cwd(), file), "utf8"))).toBe(false);
  });

  it("the guard catches a 502 when one is there", () => {
    expect(answers502(`return { ok: false, refusal: "unknown", status: 502, error: "x" };`)).toBe(true);
    expect(answers502(`return { kind: "refused", code: "provider_refused", status:502 };`)).toBe(true);
    expect(answers502(`return { ok: false, status: 503 };`)).toBe(false);
  });
});
