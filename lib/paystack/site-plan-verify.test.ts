import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  Owner, 2026-11-28: "someone made a business plan, I received the alert on my Paystack but the user wasn't upgraded".
  Through the real activation code, with Paystack and the database mocked: a confirmed charge activates the plan, a
  charge Paystack left without a plan code still activates from our metadata at the full price, and nothing else does.
*/
let charge: Record<string, unknown> = {};
let row: { plan: string; status: string } | null = null;
const synced: Array<{ plan?: { plan_code?: string }; metadata?: { user_id?: string } }> = [];

vi.mock("@/lib/paystack/config", () => ({ getPaystackConfig: async () => ({ secretKey: "sk", publicKey: "", planPro: "PLN_pro", planBusiness: "PLN_biz", mode: "live" }) }));
const updates: Record<string, unknown>[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => {
        const q = { eq: () => q, maybeSingle: async () => ({ data: { ...row, current_period_end: "2027-01-01T00:00:00.000Z" } }) };
        return q;
      },
      update: (patch: Record<string, unknown>) => {
        updates.push(patch);
        const q = { eq: () => q };
        return q;
      },
    }),
  }),
}));
// the once-only lock on the payment-event log (owner 12-01 renewals): the first caller wins
const claims = new Set<string>();
vi.mock("@/lib/payments/events", () => ({
  claimProviderEventStrict: async (_p: string, key: string) => (claims.has(key) ? "done" : (claims.add(key), "new")),
  markProviderEvent: async () => {},
}));
const subscriptions: Record<string, unknown>[] = [];
vi.mock("./sync", () => ({ syncPaystackEvent: async (_e: string, d: (typeof synced)[number]) => void synced.push(d) }));

beforeEach(() => {
  synced.length = 0;
  updates.length = 0;
  subscriptions.length = 0;
  claims.clear();
  row = { plan: "free", status: "active" };
  vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
    if (url.endsWith("/subscription")) {
      subscriptions.push(JSON.parse(init?.body ?? "{}"));
      return new Response(JSON.stringify({ status: true, data: { subscription_code: "SUB_new", email_token: "tok" } }), { status: 200 });
    }
    const body = url.includes("/transaction/verify/") ? { status: true, data: charge } : url.includes("/plan/PLN_biz") ? { status: true, data: { amount: 450000, currency: "NGN" } } : { status: true, data: { amount: 150000, currency: "NGN" } };
    return new Response(JSON.stringify(body), { status: 200 });
  });
});

const run = async (userId: string | null) => (await import("./site-plan-verify")).activateSitePlanFromReference("ref_123456", userId);

describe("a paid Pro / Business plan on Paystack always activates", () => {
  it("a confirmed Business charge with its plan code upgrades the member", async () => {
    charge = { status: "success", amount: 450000, currency: "NGN", metadata: { user_id: "u1" }, plan: "PLN_biz" };
    expect(await run("u1")).toEqual({ ok: true, plan: "business", already: false });
    expect(synced[0]?.plan?.plan_code).toBe("PLN_biz");
    expect(synced[0]?.metadata?.user_id).toBe("u1");
  });

  it("Paystack left the plan code out — our metadata names Business, at its full price", async () => {
    charge = { status: "success", amount: 450000, currency: "NGN", metadata: { user_id: "u1", purpose: "frenz_site_plan", site_plan: "business" }, plan: {} };
    expect(await run(null)).toMatchObject({ ok: true, plan: "business" });
    expect(synced[0]?.plan?.plan_code).toBe("PLN_biz");
  });

  it("teeth: less than the plan's price, a failed charge, someone else's charge or a stranger's purpose activates nothing", async () => {
    charge = { status: "success", amount: 150000, currency: "NGN", metadata: { user_id: "u1", purpose: "frenz_site_plan", site_plan: "business" } };
    expect((await run("u1")).ok).toBe(false);
    charge = { status: "failed", amount: 450000, currency: "NGN", metadata: { user_id: "u1" }, plan: "PLN_biz" };
    expect((await run("u1")).ok).toBe(false);
    charge = { status: "success", amount: 450000, currency: "NGN", metadata: { user_id: "u2" }, plan: "PLN_biz" };
    expect((await run("u1")).ok).toBe(false);
    charge = { status: "success", amount: 450000, currency: "NGN", metadata: { user_id: "u1", purpose: "frenz_ai_topup", site_plan: "business" } };
    expect((await run("u1")).ok).toBe(false);
    expect(synced).toHaveLength(0);
  });

  it("already on the plan: nothing is written again", async () => {
    row = { plan: "business", status: "active" };
    charge = { status: "success", amount: 450000, currency: "NGN", metadata: { user_id: "u1" }, plan: "PLN_biz" };
    expect(await run("u1")).toEqual({ ok: true, plan: "business", already: true });
    expect(synced).toHaveLength(0);
  });

  it("wired in: the checkout names the plan, the webhook and the /account return both confirm with Paystack", () => {
    const checkout = readFileSync("app/api/checkout/route.ts", "utf8");
    // owner 12-01: no plan attached (every payment method) — the plan named in OUR metadata, at the plan's own price
    expect(checkout).toContain("initializeSitePlanCharge({ email: c.email, userId: c.userId, amount: facts.amount, currency: facts.currency, callbackUrl: c.callbackUrl, plan: c.planId })");
    expect(readFileSync("lib/paystack/paystack.ts", "utf8")).toContain("metadata: { user_id: opts.userId, purpose: SITE_PLAN_PURPOSE, site_plan: opts.plan },");
    const hook = readFileSync("app/api/paystack/webhook/route.ts", "utf8");
    const verifyAt = hook.indexOf("activateSitePlanFromReference(event.data.reference, null)");
    expect(verifyAt).toBeGreaterThan(0);
    expect(hook.indexOf("await syncPaystackEvent(event.event, event.data);")).toBeGreaterThan(verifyAt);
    const account = readFileSync("app/(app)/account/page.tsx", "utf8");
    const back = account.indexOf("activateSitePlanFromReference(paidRef, user.id)");
    expect(back).toBeGreaterThan(0);
    expect(account.indexOf(`supabase.from("subscriptions").select("plan, status")`)).toBeGreaterThan(back);
  });
});

describe("🔴 owner 12-01: a Pro / Business paid with ANY method — renewals on a reusable one, else the period ends", () => {
  const oneOff = (auth: Record<string, unknown> | null) => ({ status: "success", amount: 150000, currency: "NGN", metadata: { user_id: "u1", purpose: "frenz_site_plan", site_plan: "pro" }, plan: {}, customer: { customer_code: "CUS_1", email: "m@x" }, authorization: auth });
  it("a card / Google Pay (reusable) → a Paystack subscription on that method, first renewal at the end of the paid month", async () => {
    charge = oneOff({ authorization_code: "AUTH_1", reusable: true, channel: "card" });
    expect(await run("u1")).toMatchObject({ ok: true, plan: "pro" });
    expect(subscriptions).toEqual([{ customer: "CUS_1", plan: "PLN_pro", authorization: "AUTH_1", start_date: "2027-01-01T00:00:00.000Z" }]);
    expect(updates).toContainEqual(expect.objectContaining({ subscription_ref: "SUB_new", cancel_at_period_end: false }));
  });
  it("Apple Pay / bank transfer (not reusable) → no subscription; the paid month ENDS on its date (never Pro for free)", async () => {
    charge = oneOff({ authorization_code: "AUTH_2", reusable: false, channel: "apple_pay" });
    await run("u1");
    expect(subscriptions).toHaveLength(0);
    expect(updates).toContainEqual(expect.objectContaining({ cancel_at_period_end: true }));
  });
  it("the webhook and the return page both confirming → renewals set up ONCE", async () => {
    charge = oneOff({ authorization_code: "AUTH_1", reusable: true, channel: "card" });
    await run("u1");
    row = { plan: "free", status: "active" }; // as if the second caller raced in before the row showed Pro
    await run(null);
    expect(subscriptions).toHaveLength(1);
  });
  it("a charge Paystack made FOR a plan (a renewal) never sets up a second subscription", async () => {
    charge = { status: "success", amount: 150000, currency: "NGN", metadata: { user_id: "u1" }, plan: "PLN_pro", customer: { customer_code: "CUS_1" }, authorization: { authorization_code: "AUTH_1", reusable: true } };
    await run("u1");
    expect(subscriptions).toHaveLength(0);
  });
});
