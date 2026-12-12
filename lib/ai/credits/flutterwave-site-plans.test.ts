import { beforeEach, describe, expect, it, vi } from "vitest";

import type { VerifiedCharge } from "@/lib/payments/charge";
import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/**
 * Owner, 2026-10-23: "Pro and business should be Flutterwave too". The REAL /api/checkout and /api/billing/portal
 * routes, plan attempts, the Flutterwave site-plan lifecycle and getUserPlan over an in-memory database; every
 * Flutterwave and Paystack answer is scripted (no network).
 */

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://x.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
});

let db: FakeDb;
const calls: string[] = [];
let fwPlan: { id: string; amountMinor: number | null; currency: string; interval: string; active: boolean };
let fwCheckout: (o: { reference: string }) => Promise<string>;
let fwVerify: (ref: string) => VerifiedCharge;
let fwSubs: { id: string; status: string; plan: string; email: string; amount: number | null; tx?: string; renewalTxs?: string[] }[];
const ghsRate: number | null = 1221;

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: USER, email: "a@b.co" } } }) } }) }));
vi.mock("@/lib/ai/credits/plan-welcome", () => ({ welcomeAiPlan: async () => {}, welcomeSitePlan: async () => {} }));
vi.mock("@/lib/analytics/events", () => ({ trackEvent: () => {} }));
vi.mock("@/lib/monetization/promo", () => ({ isPromoActiveNow: async () => false }));
// Part 6: the /pricing price members are SHOWN — a Flutterwave plan is sold only at exactly this amount
let shown: { pro: string; business: string };
// the Nigeria 3-month bundles (2026-10-24), Admin → Pricing — the owner's $4.99 / $12.99
let quarterPrices: { pro: string; business: string } = { pro: "$4.99", business: "$12.99" };
vi.mock("@/lib/monetization/pricing", () => ({ getPricing: async () => ({ pro: { name: "Pro", price: shown.pro, period: "/mo" }, business: { name: "Business", price: shown.business, period: "/mo" }, ngQuarterly: quarterPrices }) }));
vi.mock("@/lib/landing/settings", async () => {
  const { normalizeAiWalletConfig } = await import("@/lib/ai/credits/wallet-config");
  return { getLandingSettings: async () => ({ frenzAiCurrency: "USD", frenzAiPlans: { enabled: true, wallet: { ...normalizeAiWalletConfig(null), paystackCountries: ["NG", "GH"] }, plans: {} }, frenzAiCharacterReplace: { recharge: { checkoutCurrency: "NGN" } } }) };
});
// the live rate (2026-10-24 naira months): ₦1,600 per dollar
vi.mock("@/lib/ai/character-replace/fx-rate-server", () => ({ resolveCheckoutRate: async () => ({ minorPerUsd: 160_000 }) }));
vi.mock("@/lib/paystack/paystack", async (orig) => ({
  ...(await orig<typeof import("@/lib/paystack/paystack")>()),
  paystackEnabled: async () => true,
  planCodeForPlan: async (p: string) => (p === "pro" ? "PLN_pro" : "PLN_biz"),
  initializeTransaction: async (o: { planCode: string; reference?: string }) => (calls.push(`paystack:init:${o.planCode}:${o.reference ?? "paystack-ref"}`), "https://checkout.paystack.com/x"),
  // owner 12-01: the Pro / Business checkout charges the plan's own price with NO plan attached (every payment method) —
  // recorded under the same marker, so the routing expectations below are unchanged
  planFacts: async () => ({ amount: 150000, currency: "NGN" }),
  initializeSitePlanCharge: async (o: { plan: "pro" | "business" }) => (calls.push(`paystack:init:${o.plan === "pro" ? "PLN_pro" : "PLN_biz"}:paystack-ref`), "https://checkout.paystack.com/x"),
  subscriptionManageLink: async () => "https://paystack.com/manage/x",
}));
vi.mock("@/lib/flutterwave/client", async (orig) => ({
  ...(await orig<typeof import("@/lib/flutterwave/client")>()),
  readFlutterwavePlan: async (id: string) => (calls.push(`fw:plan:${id}`), fwPlan),
  createFlutterwaveCheckout: async (o: { reference: string; paymentPlan?: string; amountMinor: number; currency: string }) => (calls.push(`fw:checkout:${o.paymentPlan}:${o.amountMinor}:${o.currency}:${db.tables.ai_topup_attempts?.some((r) => r.reference === o.reference) ? "row-first" : "NO-ROW"}`), fwCheckout(o)),
  verifyFlutterwaveByReference: async (ref: string) => fwVerify(ref),
  // Flutterwave's own live rate (2026-10-26): GH₵12.21 per dollar
  readFlutterwaveUsdRate: async (cur: string) => (cur === "GHS" ? ghsRate : null),
  findFlutterwaveSubscriptions: async (q: { email?: string; plan?: string; transactionId?: string }) =>
    fwSubs.filter((s) => (!q.transactionId || s.tx === q.transactionId || (s.renewalTxs ?? []).includes(q.transactionId)) && (!q.email || s.email === q.email) && (!q.plan || s.plan === q.plan)),
  cancelFlutterwaveSubscription: async (id: string) => {
    calls.push(`fw:cancel:${id}`);
    for (const s of fwSubs) if (s.id === id) s.status = "cancelled";
  },
}));

const USER = "11111111-1111-4111-8111-111111111111";
const ENV = { FLUTTERWAVE_SECRET_KEY: "FLWSECK_TEST-k", FLUTTERWAVE_SECRET_HASH: "h", FLUTTERWAVE_VERIFIED_CURRENCIES: "USD", FLUTTERWAVE_ENABLED_PURPOSES: "site_subscription", FLUTTERWAVE_AMOUNT_UNIT: "major", FLUTTERWAVE_PLAN_PRO: "501", FLUTTERWAVE_PLAN_BUSINESS: "502" };
const setEnv = (on: boolean) => {
  for (const [k, v] of Object.entries(ENV)) {
    if (on) process.env[k] = v;
    else delete process.env[k];
  }
};

const { POST: CHECKOUT } = await import("@/app/api/checkout/route");
const { POST: PORTAL } = await import("@/app/api/billing/portal/route");
const { handleFlutterwaveRenewal, handleFlutterwaveSubscriptionCancelled, expireFlutterwaveSitePlans } = await import("./flutterwave-plans");
const { getUserPlan, flutterwaveSitePlanCurrent } = await import("@/lib/monetization/plan");
const { scriptPlanBillingRpcs } = await import("@/lib/testing/plan-billing-model");

const checkout = (body: Record<string, unknown> = { plan: "pro" }, country?: string) => CHECKOUT(new Request("https://frenzsave.com/api/checkout", { method: "POST", headers: { "content-type": "application/json", "cf-ipcountry": country ?? "GH" }, body: JSON.stringify(body) }));
const portal = (body?: Record<string, unknown>) => PORTAL(new Request("https://frenzsave.com/api/billing/portal", { method: "POST", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }));
const attempts = () => (db.tables.ai_topup_attempts ?? []).filter((r) => r.purpose === "site_subscription");
const sub = () => (db.tables.subscriptions ?? [])[0];
const role = () => (db.tables.profiles ?? [])[0]?.role;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const DAY = 86_400_000;
const fwCharge = (ref: string | null, over: Partial<VerifiedCharge> = {}): VerifiedCharge => ({ provider: "flutterwave", reference: ref, externalId: "901", status: "success", amountMinor: 900, currency: "USD", channel: "card", paidAt: new Date().toISOString(), reason: null, customerEmail: "a@b.co", ...over });
const fwRow = (over: Record<string, unknown> = {}) => ({ id: USER, user_id: USER, plan: "pro", status: "active", provider: "flutterwave", customer_ref: "a@b.co", subscription_ref: "55", plan_code: "501", contract_amount_minor: 900, contract_currency: "USD", contract_interval: "monthly", current_period_end: new Date(Date.now() + 10 * DAY).toISOString(), cancel_at_period_end: false, last_reference: null, ...over });

beforeEach(() => {
  db = fakeDb({ ai_topup_attempts: [], ai_subscriptions: [], subscriptions: [], profiles: [{ id: USER, role: "user" }], financial_audit_log: [], plan_renewals: [], plan_billing_reviews: [] });
  scriptPlanBillingRpcs(db);
  delete process.env.FLUTTERWAVE_RENEWAL_TX_LOOKUP;
  db.unique.ai_topup_attempts = [["reference"]];
  db.unique.subscriptions = [["user_id"]];
  calls.length = 0;
  fwPlan = { id: "501", amountMinor: 900, currency: "USD", interval: "monthly", active: true };
  shown = { pro: "$9.00", business: "$9.00" };
  fwCheckout = async (o) => `https://checkout.flutterwave.com/pay/${o.reference}`;
  fwVerify = (ref) => fwCharge(ref);
  // the subscription Flutterwave creates for the first charge (transaction 901), on the Pro plan 501
  fwSubs = [{ id: "55", status: "active", plan: "501", email: "a@b.co", amount: 9, tx: "901" }];
  setEnv(true);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("renewals, cancellation and expiry (Part 3.3)", () => {
  it("by default a subscriber's charge is held for review — no time added; proven ones are extended once", async () => {
    db.tables.subscriptions!.push(fwRow({ current_period_end: new Date(Date.now() + DAY).toISOString() }));
    const before = Date.parse(String(sub()!.current_period_end));
    expect(await handleFlutterwaveRenewal(fwCharge("Links-1", { externalId: "777" }))).toMatchObject({ outcome: "renewal:review" });
    expect(Date.parse(String(sub()!.current_period_end))).toBe(before);

    process.env.FLUTTERWAVE_RENEWAL_TX_LOOKUP = "confirmed";
    fwSubs[0]!.renewalTxs = ["778"];
    expect(await handleFlutterwaveRenewal(fwCharge("Links-1", { externalId: "778" }))).toMatchObject({ outcome: "renewal:applied" });
    const after = Date.parse(String(sub()!.current_period_end));
    expect(after - before).toBeGreaterThan(27 * DAY);
    expect(await handleFlutterwaveRenewal(fwCharge("Links-1", { externalId: "778" }))).toMatchObject({ outcome: "renewal:duplicate" });
    expect(Date.parse(String(sub()!.current_period_end))).toBe(after);
    expect(role()).toBe("pro");
  });

  it("H3 — subscription.cancelled (the documented object payload), confirmed: Pro STAYS until the paid-through time, then the sweep ends it", async () => {
    db.tables.subscriptions!.push(fwRow());
    db.tables.profiles![0]!.role = "pro";
    fwSubs[0]!.status = "cancelled";
    const payload = { status: "deactivated", currency: "USD", amount: 9, customer: { email: "a@b.co", full_name: "Anonymous customer" }, plan: { id: 501, name: "Pro", amount: 9, currency: "USD", interval: "monthly", duration: 0, status: "cancel", date_created: "2026-10-01" } };
    expect(await handleFlutterwaveSubscriptionCancelled(payload)).toMatchObject({ outcome: "cancel:confirmed" });
    expect(sub()).toMatchObject({ status: "active", cancel_at_period_end: true });
    expect(role()).toBe("pro");
    expect(await getUserPlan(USER)).toBe("pro");
    expect(await expireFlutterwaveSitePlans()).toEqual({ expired: 0, errors: 0 });
    // the paid period ends: no renewal grace after a cancellation
    sub()!.current_period_end = ago(60_000);
    expect(await getUserPlan(USER)).toBe("free");
    expect(await expireFlutterwaveSitePlans()).toEqual({ expired: 1, errors: 0 });
    expect(sub()!.status).toBe("canceled");
    expect(role()).toBe("user");
  });

  it("subscription.cancelled for a plan the member does not hold here → a review; nothing changes", async () => {
    db.tables.subscriptions!.push(fwRow());
    expect(await handleFlutterwaveSubscriptionCancelled({ customer: { email: "a@b.co" }, plan: { id: 502 } })).toMatchObject({ outcome: "cancel:review" });
    expect(sub()!.cancel_at_period_end).toBe(false);
  });

  it("the member's own cancel: ask first, then cancelled by the stored id and CONFIRMED; access stays to the period end", async () => {
    db.tables.subscriptions!.push(fwRow());
    expect(await (await portal()).json()).toMatchObject({ flutterwave: true, cancelled: false });
    expect(calls).toEqual([]);
    expect(await (await portal({ action: "cancel" })).json()).toMatchObject({ ok: true });
    expect(calls).toEqual(["fw:cancel:55"]);
    expect(sub()).toMatchObject({ status: "active", cancel_at_period_end: true });
    expect(await getUserPlan(USER)).toBe("pro");
  });

  it("a Paystack member still gets Paystack's manage link", async () => {
    db.tables.subscriptions!.push(fwRow({ provider: "paystack", subscription_ref: "SUB_x" }));
    expect(await (await portal()).json()).toEqual({ url: "https://paystack.com/manage/x" });
  });

  it("expiry: past the period + grace with no renewal → past due, role user; inside the grace, a Paystack row and an admin are left alone", async () => {
    db.tables.subscriptions!.push(fwRow({ current_period_end: ago(4 * DAY) }));
    db.tables.profiles![0]!.role = "pro";
    expect(await expireFlutterwaveSitePlans()).toEqual({ expired: 1, errors: 0 });
    expect(sub()!.status).toBe("past_due");
    expect(role()).toBe("user");

    db = fakeDb({ subscriptions: [fwRow({ current_period_end: ago(2 * DAY) }), { ...fwRow({ current_period_end: ago(30 * DAY), provider: "paystack" }), id: "p", user_id: "p" }], profiles: [{ id: USER, role: "admin" }] });
    scriptPlanBillingRpcs(db);
    expect(await expireFlutterwaveSitePlans()).toEqual({ expired: 0, errors: 0 });
    db.tables.subscriptions![0]!.current_period_end = ago(5 * DAY);
    expect(await expireFlutterwaveSitePlans()).toEqual({ expired: 1, errors: 0 });
    expect(role()).toBe("admin");
    expect(db.tables.subscriptions![1]!.status).toBe("active");
  });

  it("M3 — the sweep read the row as expired, a renewal landed, THEN the sweep wrote: the renewed member stays Pro", async () => {
    process.env.FLUTTERWAVE_RENEWAL_TX_LOOKUP = "confirmed";
    db.tables.subscriptions!.push(fwRow({ current_period_end: ago(5 * DAY) }));
    db.tables.profiles![0]!.role = "pro";
    fwSubs[0]!.renewalTxs = ["779"];
    // 1. the sweep's query sees it expired …
    const original = db.rpc.expire_flutterwave_site_plan!;
    db.rpc.expire_flutterwave_site_plan = async (a) => {
      // 2. … a verified renewal is applied between that query and the sweep's write …
      await handleFlutterwaveRenewal(fwCharge("Links-1", { externalId: "779" }));
      // 3. … and the write re-checks the period (the function's re-check under the row lock)
      return original(a);
    };
    expect(await expireFlutterwaveSitePlans()).toEqual({ expired: 0, errors: 0 });
    expect(sub()!.status).toBe("active");
    expect(role()).toBe("pro");
    expect(await getUserPlan(USER)).toBe("pro");
  });

  it("getUserPlan: a Flutterwave plan counts inside its paid period (+3 days only while a renewal may come); Paystack rows as before", async () => {
    expect(flutterwaveSitePlanCurrent({ provider: "flutterwave", current_period_end: ago(2 * DAY) })).toBe(true);
    expect(flutterwaveSitePlanCurrent({ provider: "flutterwave", current_period_end: ago(2 * DAY), cancel_at_period_end: true })).toBe(false);
    expect(flutterwaveSitePlanCurrent({ provider: "flutterwave", current_period_end: ago(4 * DAY) })).toBe(false);
    expect(flutterwaveSitePlanCurrent({ provider: "flutterwave", current_period_end: null })).toBe(false);
    // a renewing Paystack card subscription stays lifecycle-driven (a stale date never drops a paying member) …
    expect(flutterwaveSitePlanCurrent({ provider: "paystack", current_period_end: ago(400 * DAY) })).toBe(true);
    // … only one SET TO END follows its date (2026-11-28)
    expect(flutterwaveSitePlanCurrent({ provider: "paystack", current_period_end: ago(DAY), cancel_at_period_end: true })).toBe(false);
    db.tables.subscriptions!.push(fwRow({ current_period_end: ago(4 * DAY) }));
    expect(await getUserPlan(USER)).toBe("free");
  });
});

/**
 * Nigeria, two buttons (owner, 2026-10-24): "Bank transfer / USSD — 1 month" is ONE month paid once in naira (every naira
 * method — no payment plan); "Card — renews monthly" is a real Flutterwave subscription, on the naira plan when one is set.
 */
describe("Nigeria — a one-off naira month, or a card subscription", () => {
  const NAIRA_MONTH = 900 * 1600; // the shown $9.00 at ₦1,600/$ = ₦14,400 = 1,440,000 kobo
  beforeEach(() => {
    process.env.FLUTTERWAVE_VERIFIED_CURRENCIES = "USD,NGN";
  });

  it("paying again for the SAME plan while it runs adds a month from its current end", async () => {
    const { activateOneOffSitePlan: activate } = await import("./flutterwave-plans");
    const runningEnd = new Date(Date.now() + 10 * DAY).toISOString();
    db.tables.subscriptions = [{ user_id: USER, plan: "pro", status: "active", provider: "flutterwave", subscription_ref: null, cancel_at_period_end: true, current_period_end: runningEnd, last_reference: "frenz_site_fw_old" }];
    expect(await activate({ userId: USER, plan: "pro", reference: "frenz_site_fw_new", charge: fwCharge("frenz_site_fw_new", { amountMinor: NAIRA_MONTH, currency: "NGN" }) })).toEqual({ ok: true });
    const end = Date.parse(String(sub()!.current_period_end));
    expect(end - Date.parse(runningEnd)).toBeGreaterThan(27 * DAY);
    // the same reference again: nothing more
    expect(await activate({ userId: USER, plan: "pro", reference: "frenz_site_fw_new", charge: fwCharge("frenz_site_fw_new", { amountMinor: NAIRA_MONTH, currency: "NGN" }) })).toEqual({ ok: true });
    expect(Date.parse(String(sub()!.current_period_end))).toBe(end);
  });

  it("🔴 never beside an auto-renewing subscription: no one-off checkout, and a paid one is held for review, not applied", async () => {
    const { openOneOffPlanCheckout } = await import("./plan-oneoff");
    const { activateOneOffSitePlan: activate } = await import("./flutterwave-plans");
    db.tables.subscriptions = [{ user_id: USER, plan: "pro", status: "active", provider: "flutterwave", subscription_ref: "55", cancel_at_period_end: false, current_period_end: new Date(Date.now() + 10 * DAY).toISOString() }];
    expect(await openOneOffPlanCheckout({ market: "NG", purpose: "site_subscription", userId: USER, email: "a@b.co", plan: "business", shownUsdCents: 900, title: "x", callbackUrl: "https://x" })).toBeNull();
    expect(await activate({ userId: USER, plan: "business", reference: "frenz_site_fw_x", charge: fwCharge("frenz_site_fw_x", { amountMinor: NAIRA_MONTH, currency: "NGN" }) })).toMatchObject({ ok: false });
    expect(sub()).toMatchObject({ plan: "pro", subscription_ref: "55" });
    expect(db.tables.plan_billing_reviews!.some((r) => String(r.reason).includes("one-off month was paid while an auto-renewing subscription"))).toBe(true);
  });

  it("the body can only name a button — an unknown plan is refused (a billing value is never read)", async () => {
    expect((await checkout({ plan: "free" }, "NG")).status).toBe(400);
    expect((await checkout({ plan: "pro", price: 1 } as Record<string, unknown>, "NG")).status).not.toBe(200);
    expect(calls).toEqual([]);
  });
});

describe("Nigeria — the 3-month bundles (Pro $4.99, Business $12.99), paid once in naira", () => {
  beforeEach(() => {
    process.env.FLUTTERWAVE_VERIFIED_CURRENCIES = "USD,NGN";
    quarterPrices = { pro: "$4.99", business: "$12.99" };
  });

  it("outside Nigeria, or with no bundle price set, it is refused — and never falls back to a Paystack monthly plan", async () => {
    expect((await checkout({ plan: "pro", billing: "quarter" }, "GB")).ok).toBe(false);
    quarterPrices = { pro: "", business: "" };
    expect((await checkout({ plan: "pro", billing: "quarter" }, "NG")).ok).toBe(false);
    expect(calls.some((c) => c.startsWith("fw:checkout") || c.startsWith("paystack:"))).toBe(false);
    expect(attempts()).toHaveLength(0);
  });
});
