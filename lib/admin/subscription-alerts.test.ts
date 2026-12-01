import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// the alert table, as the service role sees it
const upserts: { row: Record<string, unknown>; opts: Record<string, unknown> }[] = [];
let upsertError: { code: string } | null = null;
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      upsert: async (row: Record<string, unknown>, opts: Record<string, unknown>) => {
        upserts.push({ row, opts });
        return { error: upsertError };
      },
    }),
  }),
}));
vi.mock("@/lib/notify", () => ({ alertEmailHtml: () => "", sendAdminEmail: async () => true }));
vi.mock("@/lib/push/web-push", () => ({ sendPushToUser: async () => undefined }));
vi.mock("@/lib/support/chat", () => ({ resolveAdminUserIds: async () => [] }));

const { fundingSource, queueFundingAlert } = await import("./funding-alerts");
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("🔴 admins hear about every subscription (owner, 2026-11-30: 'admin no longer receive email or push when a user subscribe')", () => {
  beforeEach(() => {
    upserts.length = 0;
    upsertError = null;
  });

  it("names Pro and Business subscriptions — never 'AI credit funding'", () => {
    expect(fundingSource("site_subscription", "pro")).toBe("Pro subscription");
    expect(fundingSource("site_subscription", "business")).toBe("Business subscription");
    expect(fundingSource("site_subscription", "business · renewal")).toBe("Business subscription");
    expect(fundingSource("site_subscription", null)).toBe("Pro subscription");
    expect(fundingSource("wallet_topup")).toBe("AI credit funding");
  });

  it("queues one alert keyed by the payment's own reference (a second delivery adds nothing)", async () => {
    await queueFundingAlert({ reference: "T123", userId: "u1", purpose: "site_subscription", amountMinor: 750_000, currency: "ngn", provider: "paystack", itemId: "pro" });
    expect(upserts).toEqual([{ row: { reference: "T123", user_id: "u1", purpose: "site_subscription", amount_cents: 750_000, currency: "NGN", provider: "paystack", item_id: "pro" }, opts: { onConflict: "reference", ignoreDuplicates: true } }]);
  });

  it("queues nothing without a reference or an amount, and never throws when the table refuses", async () => {
    await queueFundingAlert({ reference: "", userId: "u1", purpose: "site_subscription", amountMinor: 100, currency: "USD", provider: "wallet" });
    await queueFundingAlert({ reference: "R1", userId: "u1", purpose: "site_subscription", amountMinor: 0, currency: "USD", provider: "wallet" });
    expect(upserts).toHaveLength(0);
    upsertError = { code: "42P01" };
    await expect(queueFundingAlert({ reference: "R2", userId: "u1", purpose: "site_subscription", amountMinor: 100, currency: "USD", provider: "wallet" })).resolves.toBeUndefined();
  });

  it("a Paystack Pro / Business charge alerts — only on charge.success, only when its OWN plan code names the plan", () => {
    const s = src("lib/paystack/sync.ts");
    expect(s).toMatch(/if \(eventType === "charge\.success" && status === "active" && \(plan === "pro" \|\| plan === "business"\) && data\.reference && Number\(data\.amount\) > 0\) \{\s*const \{ queueFundingAlert \}/);
    expect(s).toContain('purpose: "site_subscription", amountMinor: Number(data.amount), currency: data.currency ?? "NGN", provider: "paystack", itemId: plan');
    // the return-page path hands the verified charge's amount through, so it alerts too
    expect(src("lib/paystack/site-plan-verify.ts")).toMatch(/amount: charge\.amount,\s*\n\s*currency: charge\.currency,/);
  });

  it("a plan paid from the wallet alerts — the first month and every renewal, by the purchase's reference", () => {
    const s = src("lib/plans/wallet-plans.ts");
    expect(s).toContain('await queueFundingAlert({ reference: ref, userId: input.userId, purpose: input.target === "ai_plan" ? "ai_subscription" : "site_subscription", amountMinor: facts.cents, currency: "USD", provider: "wallet"');
  });

  it("teeth: the flush labels each row with its plan", () => {
    expect(src("lib/admin/funding-alerts.ts")).toContain("const source = fundingSource(row.purpose, row.item_id);");
  });
});
