import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/**
 * Owner, 2026-12-13: "A subscription from Ghana mobile money failed". Mobile money is approved on the payer's phone,
 * sometimes after the hosted checkout's hour, when the sweep has already marked the attempt abandoned. The provider's
 * verified PAID event used to be acknowledged as "final:abandoned": paid, and still on Free. Drives the real
 * settleAttemptFromWebhook → reconcilePlanAttempt over an in-memory database; only the activation is recorded.
 */

let db: FakeDb;
const activated: { userId: string; plan: string; reference: string }[] = [];

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/bachs/config", () => ({ bachsEnabled: () => true }));
vi.mock("@/lib/ai/credits/flutterwave-plans", () => ({
  activateOneOffSitePlan: async (a: { userId: string; plan: string; reference: string }) => (activated.push({ userId: a.userId, plan: a.plan, reference: a.reference }), { ok: true }),
  activateOneOffAiPlan: async () => ({ ok: true }),
  activateFlutterwavePlan: async () => ({ ok: true }),
  activateFlutterwaveSitePlan: async () => ({ ok: true }),
  queueBillingReview: async () => {},
}));

const { settleAttemptFromWebhook } = await import("./plan-webhook");

const USER = "22222222-2222-4222-8222-222222222222";
const REF = "frenz_site_bx_6d7522180d7845cca1f3f5bf315049a4";
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const config = { enabled: true, plans: {} } as never;
const seed = (status: string) =>
  db.tables.ai_topup_attempts!.push({
    reference: REF,
    user_id: USER,
    provider: "bachs",
    purpose: "site_subscription",
    status,
    item_id: "pro",
    amount_cents: 140,
    currency: "USD",
    provider_amount: 140,
    provider_currency: "USD",
    checkout_url: "https://checkout.bachs.io/c/x",
    metadata: { one_off_period: "monthly" },
    created_at: ago(2 * 3600_000),
    updated_at: ago(3600_000),
  });
const paid = (over: Record<string, unknown> = {}) => ({ provider: "bachs" as const, reference: REF, externalId: "chk_late", status: "success" as const, amountMinor: 140, currency: "USD", channel: "mobile_money", paidAt: null, reason: null, ...over });
const row = () => db.tables.ai_topup_attempts!.find((r) => r.reference === REF)!;

beforeEach(() => {
  db = fakeDb({ ai_topup_attempts: [], financial_audit_log: [] });
  activated.length = 0;
});

describe("a subscription paid after its checkout was given up on", () => {
  it("🔴 abandoned, then a verified paid event → Pro is granted and the attempt is settled", async () => {
    seed("abandoned");
    const out = await settleAttemptFromWebhook(REF, config, paid());
    expect(out.outcome).toBe("settled");
    expect(activated).toEqual([{ userId: USER, plan: "pro", reference: REF }]);
    expect(row().status).toBe("success");
  });

  it("a failed attempt paid late is rescued the same way", async () => {
    seed("failed");
    expect((await settleAttemptFromWebhook(REF, config, paid())).outcome).toBe("settled");
    expect(activated).toHaveLength(1);
  });

  it("teeth: a late payment of the WRONG amount still ends as a mismatch — no Pro", async () => {
    seed("abandoned");
    expect((await settleAttemptFromWebhook(REF, config, paid({ amountMinor: 50 }))).outcome).toBe("mismatched");
    expect(activated).toHaveLength(0);
    expect(row().status).toBe("mismatch");
  });

  it("teeth: an abandoned attempt with no successful charge stays abandoned, and a mismatch is never reopened", async () => {
    seed("abandoned");
    expect((await settleAttemptFromWebhook(REF, config, paid({ status: "abandoned" }))).outcome).toBe("final:abandoned");
    db.tables.ai_topup_attempts!.length = 0;
    seed("mismatch");
    expect((await settleAttemptFromWebhook(REF, config, paid())).outcome).toBe("final:mismatch");
    expect(activated).toHaveLength(0);
  });
});
