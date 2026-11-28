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
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) }) }) }),
}));
vi.mock("./sync", () => ({ syncPaystackEvent: async (_e: string, d: (typeof synced)[number]) => void synced.push(d) }));

beforeEach(() => {
  synced.length = 0;
  row = { plan: "free", status: "active" };
  vi.stubGlobal("fetch", async (url: string) => {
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
    expect(checkout).toContain("metadata: { purpose: SITE_PLAN_PURPOSE, site_plan: c.planId }");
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
