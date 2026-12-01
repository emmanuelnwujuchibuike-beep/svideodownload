import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/*
  A fake service-role client. Queries resolve from `tables[table]` (a row list, or a function of the recorded filters);
  rpc calls are recorded and answered from `rpcAnswers[name]`. Everything sent to the database is kept for assertions.
*/
type Call = { table: string; op: string; filters: [string, unknown][]; columns?: string; patch?: unknown };
const db = {
  calls: [] as Call[],
  rpcs: [] as { name: string; args: Record<string, unknown> }[],
  tables: {} as Record<string, unknown>,
  rpcAnswers: {} as Record<string, unknown>,
  error: null as null | { code: string },
};
function query(table: string, op: string, columns?: string, patch?: unknown) {
  const call: Call = { table, op, filters: [], columns, patch };
  db.calls.push(call);
  const result = () => {
    const t = db.tables[table];
    const data = typeof t === "function" ? (t as (c: Call) => unknown)(call) : t;
    return { data: data ?? null, error: db.error, count: Array.isArray(data) ? data.length : 0 };
  };
  const chain: Record<string, unknown> = {};
  for (const m of ["eq", "not", "in", "gte", "limit", "order"]) chain[m] = (...args: unknown[]) => { call.filters.push([m, args]); return chain; };
  chain.select = (cols: string) => { call.columns = cols; return chain; };
  chain.maybeSingle = async () => { const r = result(); return { ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data }; };
  chain.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej);
  return chain;
}
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: (cols: string) => query(table, "select", cols),
      update: (patch: unknown) => query(table, "update", undefined, patch),
    }),
    rpc: async (name: string, args: Record<string, unknown>) => {
      db.rpcs.push({ name, args });
      return db.error ? { data: null, error: db.error } : { data: db.rpcAnswers[name] ?? null, error: null };
    },
  }),
}));
// Phase 4C: the global switch is locked off; access comes from the owner-only pilot allowlist
const config = { enabled: false, durationDays: 3, feeUsdCents: 10, ngnPerUsd: 2000, markets: ["NG"], notify: {}, pilot: { enabled: true, userIds: ["u1"] } };
vi.mock("./config", () => ({ getProTrialConfig: async () => config }));
vi.mock("./notify", () => ({ scheduleTrialAlert: () => undefined }));

const engine = await import("./engine");
const alerts: { kind: string; facts: Record<string, unknown> }[] = [];
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const logs: string[] = [];

beforeEach(() => {
  db.calls = [];
  db.rpcs = [];
  db.tables = { pro_trials: [], subscriptions: null };
  db.rpcAnswers = {};
  db.error = null;
  alerts.length = 0;
  logs.length = 0;
  Object.assign(config, { enabled: false, durationDays: 3, feeUsdCents: 10, ngnPerUsd: 2000, markets: ["NG"], pilot: { enabled: true, userIds: ["u1"] } });
  engine.__setTrialAlertForTests((kind, facts) => void alerts.push({ kind, facts: facts as unknown as Record<string, unknown> }));
  for (const m of ["error", "warn", "info", "log"] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(JSON.stringify(a)));
});
afterEach(() => vi.restoreAllMocks());

const SECRET = "AUTH_live_secret_123";
const verified = (o: Partial<Parameters<typeof engine.activateVerifiedTrial>[0]> = {}) => ({
  reference: "frenz_trial_abc", transactionId: 42, status: "success", amountMinor: 20_000, currency: "NGN", channel: "card", reusable: true,
  customerCode: "CUS_1", customerEmail: "m@example.com", authorizationCode: SECRET, cardLast4: "4081", cardBrand: "visa", cardCountry: "NG", cardSignature: "SIG_raw_card_signature", ...o,
});

describe("eligibility (read-only, re-checked by the database under a lock)", () => {
  it("closed unless the account is on a switched-on pilot / outside a market / invalid fee → not eligible", async () => {
    config.pilot = { enabled: false, userIds: ["u1"] };
    expect(await engine.checkTrialEligibility("u1", "NG")).toEqual({ eligible: false, reason: "disabled" });
    config.pilot = { enabled: true, userIds: ["someone-else"] };
    expect(await engine.checkTrialEligibility("u1", "NG")).toEqual({ eligible: false, reason: "disabled" });
    // 🔴 the global switch cannot open it while it is locked (Phase 4C)
    config.enabled = true;
    expect(await engine.checkTrialEligibility("u1", "NG")).toEqual({ eligible: false, reason: "disabled" });
    config.enabled = false;
    config.pilot = { enabled: true, userIds: ["u1"] };
    expect(await engine.checkTrialEligibility("u1", "US")).toEqual({ eligible: false, reason: "market" });
    config.ngnPerUsd = 1537.5;
    config.feeUsdCents = 13;
    expect(await engine.checkTrialEligibility("u1", "NG")).toEqual({ eligible: false, reason: "fee_invalid" });
  });
  it("a member who consumed a trial is not eligible", async () => {
    db.tables.pro_trials = [{ id: "t1" }];
    expect(await engine.checkTrialEligibility("u1", "NG")).toEqual({ eligible: false, reason: "already_used" });
  });
  it("a member on another live plan is not eligible; an ended one is", async () => {
    db.tables.subscriptions = { plan: "pro", status: "active", provider: "wallet", current_period_end: new Date(Date.now() + 86_400_000).toISOString(), cancel_at_period_end: true };
    expect(await engine.checkTrialEligibility("u1", "NG")).toEqual({ eligible: false, reason: "has_plan" });
    db.tables.subscriptions = { plan: "pro", status: "active", provider: "wallet", current_period_end: new Date(Date.now() - 1000).toISOString(), cancel_at_period_end: true };
    expect((await engine.checkTrialEligibility("u1", "NG")).eligible).toBe(true);
  });
});

describe("starting an attempt pins the fee, rate and duration — and consumes nothing", () => {
  it("calls begin_pro_trial_attempt with the server's own numbers and a fresh frenz_trial_ reference", async () => {
    db.rpcAnswers.begin_pro_trial_attempt = { ok: true };
    const out = await engine.startTrialAttempt("u1", "NG");
    expect(out.ok).toBe(true);
    expect(db.rpcs[0]).toEqual({ name: "begin_pro_trial_attempt", args: { p_user: "u1", p_reference: expect.stringMatching(/^frenz_trial_[0-9a-f]{32}$/), p_fee_minor: 20_000, p_fee_currency: "NGN", p_fee_shown_minor: 10, p_fee_shown_currency: "USD", p_rate: 2000, p_duration_days: 3 } });
  });
  it("an open attempt is answered with ITS reference (no second checkout)", async () => {
    db.rpcAnswers.begin_pro_trial_attempt = { ok: false, reason: "open_attempt", reference: "frenz_trial_open" };
    expect(await engine.startTrialAttempt("u1", "NG")).toEqual({ ok: false, reason: "open_attempt", reference: "frenz_trial_open" });
  });
});

describe("🔴 activation only from Paystack's verified facts", () => {
  it("a charge that is not a success never reaches the database", async () => {
    expect(await engine.activateVerifiedTrial(verified({ status: "abandoned" }))).toEqual({ ok: false, reason: "not_paid" });
    expect(db.rpcs).toHaveLength(0);
  });
  it("sends the CURRENT duration and a HASH of the card signature — never the raw signature", async () => {
    db.rpcAnswers.activate_pro_trial = { ok: true, id: "t1", ends_at: "2026-12-04T12:00:00Z" };
    db.tables.pro_trials = [{ id: "t1", user_id: "u1" }];
    const out = await engine.activateVerifiedTrial(verified());
    expect(out).toEqual({ ok: true, trialId: "t1", endsAt: "2026-12-04T12:00:00Z", already: false });
    const args = db.rpcs[0]!.args;
    expect(args.p_duration_days).toBe(3);
    expect(args.p_card_sig_hash).toBe(engine.hashCardSignature("SIG_raw_card_signature"));
    expect(args.p_card_sig_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(args)).not.toContain("SIG_raw_card_signature");
    expect(alerts.map((a) => a.kind)).toEqual(["activated"]);
  });
  it("🔒 never returns, alerts or logs the authorization code", async () => {
    db.rpcAnswers.activate_pro_trial = { ok: true, id: "t1", ends_at: "2026-12-04T12:00:00Z" };
    db.tables.pro_trials = [{ id: "t1", user_id: "u1" }];
    const out = await engine.activateVerifiedTrial(verified());
    db.error = { code: "XX000" };
    await engine.activateVerifiedTrial(verified());
    expect(JSON.stringify(out)).not.toContain(SECRET);
    expect(JSON.stringify(alerts)).not.toContain(SECRET);
    expect(logs.join("\n")).not.toContain(SECRET);
  });
  it("a refused or non-reusable success alerts the admins and checks for a pattern", async () => {
    db.rpcAnswers.activate_pro_trial = { ok: false, reason: "not_reusable" };
    db.tables.pro_trials = [{ id: "t1", user_id: "u1" }];
    expect(await engine.activateVerifiedTrial(verified({ reusable: false }))).toEqual({ ok: false, reason: "not_reusable" });
    expect(alerts.map((a) => a.kind)).toContain("verification_failed");
  });
  it("the same payment again is idempotent and does not alert twice", async () => {
    db.rpcAnswers.activate_pro_trial = { ok: true, already: true, id: "t1", ends_at: "2026-12-04T12:00:00Z" };
    db.tables.pro_trials = [{ id: "t1", user_id: "u1" }];
    expect((await engine.activateVerifiedTrial(verified())).ok).toBe(true);
    expect(alerts).toHaveLength(0);
  });
});

describe("cancel, conversion state, expiry", () => {
  it("cancel acts on the SESSION member only, and alerts once", async () => {
    db.rpcAnswers.cancel_pro_trial = { ok: true, id: "t1", ends_at: "2026-12-04T12:00:00Z" };
    expect(await engine.cancelTrial("u1")).toEqual({ ok: true, endsAt: "2026-12-04T12:00:00Z", already: false });
    expect(db.rpcs[0]).toEqual({ name: "cancel_pro_trial", args: { p_user: "u1" } });
    db.rpcAnswers.cancel_pro_trial = { ok: true, already: true, id: "t1", ends_at: "2026-12-04T12:00:00Z" };
    await engine.cancelTrial("u1");
    expect(alerts.filter((a) => a.kind === "cancelled")).toHaveLength(1);
  });
  it("a cancel the database refuses is reported, not faked", async () => {
    db.rpcAnswers.cancel_pro_trial = { ok: false, reason: "converting" };
    expect(await engine.cancelTrial("u1")).toEqual({ ok: false, reason: "converting" });
  });
  it("claim / finish / expire pass straight to their SQL functions (no Paystack call anywhere)", async () => {
    db.rpcAnswers.claim_trial_conversion = { ok: true, reference: "frenz_trialconv_x" };
    expect(await engine.claimTrialConversion("t1")).toEqual({ ok: true, reference: "frenz_trialconv_x" });
    db.rpcAnswers.finish_trial_conversion = { ok: true };
    expect((await engine.finishTrialConversion("t1", { outcome: "action_required", reason: "send_otp" })).ok).toBe(true);
    expect(db.rpcs[1]!.args).toMatchObject({ p_outcome: "action_required", p_amount_minor: null, p_reason: "send_otp" });
    db.rpcAnswers.expire_pro_trials = 3;
    expect(await engine.expireTrials()).toBe(3);
  });
});

describe("suspicious activity is ALERT ONLY (D6)", () => {
  it("3 failures in 24 h on one account, or one card on 3 accounts in 7 days, alerts — and blocks nothing", async () => {
    db.tables.pro_trials = (c: Call) => (c.columns === "id" ? [{}, {}, {}] : [{ user_id: "a" }, { user_id: "b" }, { user_id: "c" }]);
    const s = await engine.detectSuspiciousTrialActivity("u1", "hash");
    expect(s.flagged).toEqual(["account_failures", "shared_card"]);
    expect(alerts.map((a) => a.kind)).toEqual(["suspicious", "suspicious"]);
    expect(db.calls.every((c) => c.op === "select")).toBe(true);
  });
  it("below the thresholds: no alert", async () => {
    db.tables.pro_trials = (c: Call) => (c.columns === "id" ? [{}, {}] : [{ user_id: "a" }, { user_id: "a" }]);
    expect((await engine.detectSuspiciousTrialActivity("u1", "hash")).flagged).toEqual([]);
    expect(alerts).toHaveLength(0);
  });
});

describe("🔒 the member's trial is read without credentials", () => {
  it("selects only safe columns", async () => {
    db.tables.pro_trials = [{ id: "t1", status: "active", started_at: "s", consented_charge_at: "c", ends_at: "e", cancelled_at: null, converted_at: null, card_last4: "4081", card_brand: "visa" }];
    const r = await engine.getTrialRecordForMember("u1");
    expect(r?.status).toBe("active");
    const cols = db.calls.find((c) => c.table === "pro_trials")?.columns ?? "";
    for (const secret of ["authorization_code", "subscription_email_token", "customer_email", "card_sig_hash", "customer_code"]) expect(cols).not.toContain(secret);
  });
  it("teeth: the engine's source never logs a credential field", () => {
    const s = src("lib/trial/engine.ts");
    const logLines = s.split("\n").filter((l) => /console\.(log|info|warn|error)/.test(l));
    expect(logLines.length).toBeGreaterThan(0);
    for (const l of logLines) expect(l).not.toMatch(/authorization|email_token|customerEmail|cardSignature|signature/i);
  });
});
