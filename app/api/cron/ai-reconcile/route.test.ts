import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Part 3 — the existing ai-reconcile cron now also sweeps wallet top-ups and AI plan purchases. The real
 * route; every sweep it calls is a scripted stand-in, so this checks the route's own contract:
 * authorization, bounded calls, one failing sweep never stopping the rest, aggregates only.
 */

let authorized = false;
const calls: Record<string, unknown[]> = {};
const rec = (name: string, out: unknown = {}) => vi.fn(async (...a: unknown[]) => ((calls[name] = a), out));

vi.mock("@/lib/cron/auth", () => ({ cronAuthorized: async () => authorized }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/landing/settings", () => ({ getLandingSettings: async () => ({ frenzAiPlans: { plans: {} } }) }));
vi.mock("@/lib/ai/recovery", () => ({ sweepAiJobs: rec("ai", { scanned: 0 }) }));
vi.mock("@/lib/ads-platform/payment-server", () => ({ reconcilePendingAdPayments: rec("ads") }));
vi.mock("@/lib/sub/server", () => ({ reconcilePendingSubPurchases: rec("sub") }));
vi.mock("@/lib/ai/wallet/reconcile-topups", () => ({ reconcilePendingTopups: vi.fn(async (o: unknown) => ((calls.wallet = [o]), { examined: 2, settled: 1, pending: 1, failed: 0, mismatched: 0, verificationFailed: 0, skipped: 0 })) }));
vi.mock("@/lib/ai/credits/plan-attempts", () => ({
  reconcilePendingPlanAttempts: vi.fn(async (_c: unknown, o: unknown) => {
    calls.plans = [o];
    throw new Error("paystack down");
  }),
}));
for (const [mod, fn] of [
  ["@/lib/admin/funding-alerts", "flushFundingAlerts"],
  ["@/lib/ai/weekly-top", "awardClosedWeek"],
  ["@/lib/rewards/paystack-payouts", "verifyProcessingPayouts"],
  ["@/lib/sub/payout-account", "sweepAutoWithdrawals"],
  ["@/lib/privacy/center", "sweepPrivacyExpiry"],
  ["@/lib/sub/reminders", "sweepSubReminders"],
  ["@/lib/sub/fanout", "sweepFanout"],
] as const) vi.doMock(mod, () => ({ [fn]: vi.fn(async () => ({})) }));
vi.mock("@/lib/rewards/v2-sweeps", () => ({ sweepFollowerMilestones: vi.fn(async () => ({})), sweepAffiliateCommissions: vi.fn(async () => ({})) }));

// Phase 4C.1: the Pro trial expiry sweep (the approved 0332 function) — scripted: a number, or null when the RPC failed
let trialExpiry: number | null | "throw" = 2;
vi.mock("@/lib/trial/engine", () => ({
  expireTrials: vi.fn(async (limit: number) => {
    calls.trials = [limit];
    if (trialExpiry === "throw") throw new Error("db down");
    return trialExpiry;
  }),
}));
let conversionAnswer: unknown = { due: 1, converted: 1, failed: 0, actionRequired: 0, pending: 0 };
vi.mock("@/lib/trial/conversion", () => ({
  convertDueTrials: vi.fn(async (o: unknown) => {
    calls.conversions = [o];
    if (conversionAnswer === "throw") throw new Error("paystack down");
    return conversionAnswer;
  }),
  sendTrialReminders: vi.fn(async (o: unknown) => ((calls.reminders = [o]), { due: 1, sent: 1 })),
}));
const { POST, GET } = await import("./route");
const call = (fn: typeof POST) => fn(new Request("https://frenzsave.com/api/cron/ai-reconcile", { method: "POST" }));

beforeEach(() => {
  authorized = false;
  trialExpiry = 2;
  conversionAnswer = { due: 1, converted: 1, failed: 0, actionRequired: 0, pending: 0 };
  for (const k of Object.keys(calls)) delete calls[k];
});

describe("ai-reconcile cron — wallet top-ups and AI plan purchases", () => {
  it("13 · an unauthorized request gets 403 and runs NOTHING", async () => {
    expect((await call(POST)).status).toBe(403);
    expect((await call(GET)).status).toBe(403);
    expect(calls).toEqual({});
  });

  it("authorized: both sweeps run, bounded (20 top-ups / 10 plans, with time budgets)", async () => {
    authorized = true;
    const res = await call(POST);
    expect(res.status).toBe(200);
    expect(calls.wallet).toEqual([{ limit: 20, budgetMs: 45_000 }]);
    expect(calls.plans).toEqual([{ limit: 10, budgetMs: 30_000 }]);
  });

  it("14 · one sweep failing never stops the others; the response is aggregates only", async () => {
    authorized = true;
    const body = (await (await call(POST)).json()) as Record<string, unknown>;
    expect(body.walletTopups).toEqual({ examined: 2, settled: 1, pending: 1, failed: 0, mismatched: 0, verificationFailed: 0, skipped: 0 });
    expect(body.aiPlanPurchases).toEqual({ error: "AI plan sweep failed" });
    expect(calls.ads).toBeDefined();
    expect(calls.sub).toBeDefined();
    expect(JSON.stringify(body)).not.toMatch(/frenz_|@|reference/);
  });

  it("the clock is Vercel Cron, every 10 minutes (2026-12-10: GitHub ran it 3-4 times a day) — the workflow is manual only", () => {
    const wf = readFileSync(join(process.cwd(), ".github/workflows/cron-ai-reconcile.yml"), "utf8");
    expect(wf).not.toMatch(/^\s*- cron:/m);
    expect(wf).toContain('-H "Authorization: Bearer $CRON_SECRET"');
    const crons = (JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8")) as { crons: { path: string; schedule: string }[] }).crons;
    expect(crons).toContainEqual({ path: "/api/cron/ai-reconcile", schedule: "*/10 * * * *" });
  });

  it("Phase 4C.1 · Pro trials past their end are swept every run — one bounded call (200), its count reported", async () => {
    authorized = true;
    const body = (await (await call(POST)).json()) as Record<string, unknown>;
    expect(calls.trials).toEqual([200]);
    expect(body.proTrialsExpired).toBe(2);
  });

  it("Phase 4C.1 · a failed trial sweep is VISIBLE in the response and never stops the rest", async () => {
    authorized = true;
    for (const mode of [null, "throw"] as const) {
      trialExpiry = mode;
      const res = await call(POST);
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.proTrialsExpired).toEqual({ error: "pro trial expiry failed" });
      expect(body.walletTopups).toBeDefined();
    }
  });

  it("Phase 4C.1 · unauthorized runs never reach the trial sweep", async () => {
    await call(POST);
    expect(calls.trials).toBeUndefined();
    expect(calls.conversions).toBeUndefined();
  });

  it("owner 12-01 · trials that ended are CHARGED every run (bounded: 10, 30 s), the result reported", async () => {
    authorized = true;
    const body = (await (await call(POST)).json()) as Record<string, unknown>;
    expect(calls.conversions).toEqual([{ limit: 10, budgetMs: 30_000 }]);
    expect(body.proTrialConversions).toEqual({ due: 1, converted: 1, failed: 0, actionRequired: 0, pending: 0 });
    expect(calls.reminders).toEqual([{ limit: 50 }]);
    expect(body.proTrialReminders).toEqual({ due: 1, sent: 1 });
  });

  it("owner 12-01 · a failing charge sweep is visible and never stops the expiry or the rest", async () => {
    authorized = true;
    conversionAnswer = "throw";
    const body = (await (await call(POST)).json()) as Record<string, unknown>;
    expect(body.proTrialConversions).toEqual({ error: "pro trial conversion failed" });
    expect(body.proTrialsExpired).toBe(2);
  });
});
