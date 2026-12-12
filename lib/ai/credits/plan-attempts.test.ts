import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { VerifiedCharge } from "@/lib/payments/charge";
import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/**
 * AI Pro / AI Max for members in Africa (owner 2026-12-11): ONE month through Korapay ("monthly one-off"), at the dollar
 * price members are shown. A durable attempt is written BEFORE Korapay is called, and recovery activates the plan ONCE,
 * only on Korapay's own exact record of the charge. The real checkout route and attempts module over an in-memory
 * database; Korapay scripted.
 */

let db: FakeDb;
const order: string[] = [];
let initAnswer: (o: { reference: string }) => Promise<{ url: string; paymentCurrency: string }>;
let verifyAnswer: (ref: string) => VerifiedCharge;
const welcomes: string[] = [];
let ip = "GH";

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void Promise.resolve().then(fn) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: USER, email: "a@b.co" } } }) } }) }));
vi.mock("@/lib/rate-limit", () => ({ aiJobCreateLimiter: { limit: async () => ({ success: true }) }, aiJobReadLimiter: { limit: async () => ({ success: true }) } }));
vi.mock("@/lib/ai/credits/plan-welcome", () => ({ welcomeAiPlan: async (_u: string, plan: string) => void welcomes.push(plan) }));
vi.mock("@/lib/analytics/events", () => ({ trackEvent: () => {} }));
vi.mock("@/lib/landing/settings", async () => {
  const { normalizeAiWalletConfig } = await import("@/lib/ai/credits/wallet-config");
  return {
    getLandingSettings: async () => ({
      frenzAiCurrency: "USD",
      frenzAiPlans: {
        enabled: true,
        wallet: normalizeAiWalletConfig(null),
        plans: {
          ai_pro: { enabled: true, label: "AI Pro", priceCents: 1000, dailyLimit: 50, paystackPlanCode: "" },
          ai_max: { enabled: true, label: "AI Max", priceCents: 2000, dailyLimit: 150, paystackPlanCode: "" },
        },
      },
    }),
  };
});
vi.mock("@/lib/bachs/client", async (orig) => ({
  ...(await orig<typeof import("@/lib/bachs/client")>()),
  createBachsCheckout: async (o: { reference: string }) => {
    order.push(`init:${db.tables.ai_topup_attempts?.some((r) => r.reference === o.reference) ? "row-first" : "NO-ROW"}`);
    return initAnswer(o);
  },
  verifyBachsByReference: async (ref: string) => verifyAnswer(ref),
}));
process.env.BACHS_SECRET_KEY = "sk_test_0123456789abcdef";
process.env.BACHS_WEBHOOK_SECRET = "whsec_test_0123456789";
// the dollar rail (KORAPAY_CURRENCY=USD); the naira default is covered in lib/korapay/korapay.test.ts and topup-korapay.test.ts
process.env.KORAPAY_CURRENCY = "USD";

const USER = "11111111-1111-4111-8111-111111111111";
const { POST } = await import("@/app/api/ai/subscriptions/checkout/route");
const { reconcilePendingPlanAttempts, isPlanReference } = await import("./plan-attempts");
const { getLandingSettings } = await import("@/lib/landing/settings");
const { BachsHttpError } = await import("@/lib/bachs/client");

const checkout = (plan = "ai_pro", region: string | null = "africa") =>
  POST(new Request("https://frenzsave.com/api/ai/subscriptions/checkout", { method: "POST", headers: { "content-type": "application/json", "cf-ipcountry": ip }, body: JSON.stringify(region === null ? { plan } : { plan, region }) }));
const attempts = () => (db.tables.ai_topup_attempts ?? []).filter((r) => r.purpose === "ai_subscription");
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const charge = (ref: string, over: Partial<VerifiedCharge> = {}): VerifiedCharge => ({ provider: "bachs", reference: ref, externalId: "KPY-77", status: "success", amountMinor: 1000, currency: "USD", channel: "card", paidAt: new Date().toISOString(), reason: null, ...over });
async function sweep() {
  // let every attempt be due (older than the 2-minute floor and the 5-minute recheck)
  for (const r of attempts()) {
    r.created_at = ago(20 * 60_000);
    r.updated_at = ago(20 * 60_000);
  }
  return reconcilePendingPlanAttempts((await getLandingSettings()).frenzAiPlans as never);
}

beforeEach(() => {
  db = fakeDb({ ai_topup_attempts: [], ai_subscriptions: [] });
  db.unique.ai_topup_attempts = [["reference"]];
  db.defaults.ai_topup_attempts = { updated_at: new Date(0).toISOString() };
  order.length = 0;
  welcomes.length = 0;
  ip = "GH";
  initAnswer = async (o) => ({ url: `https://checkout.korapay.com/${o.reference}`, paymentCurrency: "GHS" });
  verifyAnswer = (ref) => charge(ref);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("the region check comes first (owner 2026-12-11)", () => {
  it("no region, or the rest of the world, opens nothing here — the wallet is that member's way to pay", async () => {
    expect((await checkout("ai_pro", null)).status).toBe(400);
    expect((await checkout("ai_pro", "world")).status).toBe(409);
    expect(order).toEqual([]);
    expect(attempts()).toHaveLength(0);
  });
  it("🔴 Africa picked from outside Africa (a VPN or a wrong pick): refused, nothing written or opened", async () => {
    ip = "US";
    const res = await checkout();
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "REGION_BLOCKED" });
    expect(order).toEqual([]);
    expect(attempts()).toHaveLength(0);
  });
});

describe("AI plan checkout — the attempt is written first", () => {
  it("our reference, the member, the plan, Korapay and the EXACT dollar price are stored BEFORE Korapay is called", async () => {
    const res = await checkout();
    expect(res.status).toBe(200);
    expect(order).toEqual(["init:row-first"]);
    const [a] = attempts();
    expect(isPlanReference(a!.reference)).toBe(true);
    expect(String(a!.reference)).toMatch(/^frenz_ai_plan_bx_/);
    expect(a).toMatchObject({ user_id: USER, provider: "bachs", purpose: "ai_subscription", item_id: "ai_pro", provider_amount: 1000, provider_currency: "USD", checkout_url: expect.stringContaining("checkout.korapay.com") });
  });

  it("a second tap reuses the open checkout — one intent, one checkout", async () => {
    await checkout();
    const again = await (await checkout()).json();
    expect(again).toMatchObject({ reused: true });
    expect(order).toHaveLength(1);
    expect(attempts()).toHaveLength(1);
  });

  it("🔴 an UNKNOWN outcome (timeout) is held; the next tap does NOT open a second checkout while Korapay may have it", async () => {
    initAnswer = async () => {
      throw Object.assign(new Error("aborted"), { name: "TimeoutError" });
    };
    expect((await checkout()).status).toBe(503);
    expect(attempts()[0]).toMatchObject({ status: "verification_required" });
    verifyAnswer = (ref) => charge(ref, { status: "pending" });
    const res = await checkout();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "PAYMENT_CONFIRMING" });
    expect(order).toHaveLength(1);
  });

  it("a held attempt Korapay never created is released, and a new checkout may open", async () => {
    initAnswer = async () => {
      throw new BachsHttpError("upstream", 502);
    };
    await checkout();
    verifyAnswer = (ref) => charge(ref, { status: "not_found", amountMinor: null, currency: null });
    initAnswer = async (o) => ({ url: `https://checkout.korapay.com/${o.reference}`, paymentCurrency: "GHS" });
    expect((await checkout()).status).toBe(200);
    expect(attempts().map((a) => a.status).sort()).toEqual(["failed", "pending"]);
  });

  it("a definite refusal (4xx) closes the attempt as failed", async () => {
    initAnswer = async () => {
      throw new BachsHttpError("Invalid currency", 400);
    };
    expect((await checkout()).status).toBe(503);
    expect(attempts()[0]).toMatchObject({ status: "failed" });
  });
});

describe("AI plan recovery — activated once, only on an exact verified charge", () => {
  it("a paid checkout nobody came back from is activated by the sweep — ONE month, ONCE, however often it runs", async () => {
    await checkout();
    const s1 = await sweep();
    expect(s1).toMatchObject({ settled: 1 });
    expect(db.tables.ai_subscriptions).toHaveLength(1);
    expect(db.tables.ai_subscriptions![0]).toMatchObject({ user_id: USER, plan: "ai_pro", status: "active", provider: "bachs" });
    expect(attempts()[0]).toMatchObject({ status: "success", charge_id: "KPY-77" });
    const s2 = await sweep();
    expect(s2.examined).toBe(0);
    expect(db.tables.ai_subscriptions).toHaveLength(1);
  });

  it("wrong amount, wrong currency, another reference or another rail → no plan, held as a mismatch", async () => {
    for (const over of [{ amountMinor: 999 }, { amountMinor: 1001 }, { currency: "NGN" }, { reference: "frenz_ai_plan_bx_other" }, { provider: "paystack" as const }]) {
      db = fakeDb({ ai_topup_attempts: [], ai_subscriptions: [] });
      db.unique.ai_topup_attempts = [["reference"]];
      await checkout();
      verifyAnswer = (ref) => charge(ref, over);
      const s = await sweep();
      expect(s, JSON.stringify(over)).toMatchObject({ settled: 0 });
      expect(db.tables.ai_subscriptions, JSON.stringify(over)).toHaveLength(0);
      verifyAnswer = (ref) => charge(ref);
    }
  });

  it("a failed charge grants nothing and is closed; a verify that cannot be read leaves it open", async () => {
    await checkout();
    verifyAnswer = () => {
      throw Object.assign(new Error("aborted"), { name: "TimeoutError" });
    };
    expect(await sweep()).toMatchObject({ verificationFailed: 1 });
    expect(attempts()[0]!.status).toBe("pending");
    verifyAnswer = (ref) => charge(ref, { status: "failed" });
    expect(await sweep()).toMatchObject({ failed: 1 });
    expect(db.tables.ai_subscriptions).toHaveLength(0);
  });
});

describe("plans that still renew on Paystack run to their end", () => {
  it("the sweep touches only OUR references; Paystack's renewal events stay with Paystack's webhook", () => {
    expect(isPlanReference("frenz_ai_plan_2b1c8f8e-1111-4111-8111-111111111111")).toBe(true);
    expect(isPlanReference("frenz_ai_plan_kp_2b1c8f8e-1111-4111-8111-111111111111")).toBe(true);
    expect(isPlanReference(`frenz_ai_plan_bx_${"a".repeat(32)}`)).toBe(true);
    for (const r of ["T123456789", "re4lyvq3s3", "frenz_cr_topup_2b1c8f8e-1111-4111-8111-111111111111", "frenz_bachs_plan_1"]) expect(isPlanReference(r), r).toBe(false);
    const hook = readFileSync(join(process.cwd(), "app/api/paystack/webhook/route.ts"), "utf8");
    for (const e of ["subscription.create", "subscription.disable", "subscription.not_renew", "invoice.update", "invoice.payment_failed"]) expect(hook).toContain(`"${e}"`);
  });

  it("🔴 a member whose plan still renews on a card can't buy a Korapay month beside it (it would keep charging)", async () => {
    db.tables.ai_subscriptions = [{ user_id: USER, plan: "ai_pro", status: "active", provider: "paystack", cancel_at_period_end: false, current_period_end: new Date(Date.now() + 10 * 86_400_000).toISOString() }];
    const res = await checkout("ai_max");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "RENEWING_ELSEWHERE" });
    expect(order).toEqual([]);
  });
});
