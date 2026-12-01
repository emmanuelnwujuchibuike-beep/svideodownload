import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/*
  The automatic Pro charge when a trial ends. The database functions are scripted (their own rules are proven by the
  0332 PGlite harness); Paystack is a scripted fetch. What is checked here: who is charged, how often, with what, and
  what is recorded for every kind of answer — above all that nothing is ever charged twice.
*/

const TRIAL = "6f1f8a8e2c3b4c5d8e9f0a1b2c3d4e5f";
const TRIAL_ID = "6f1f8a8e-2c3b-4c5d-8e9f-0a1b2c3d4e5f";
const REF = `frenz_trialconv_${TRIAL}`;
const row = (o: Record<string, unknown> = {}) => ({
  id: TRIAL_ID,
  user_id: "member-1",
  status: "active",
  conversion_reference: null,
  conversion_attempted_at: null,
  customer_email: "m@example.com",
  customer_code: "CUS_1",
  authorization_code: "AUTH_secret_code",
  card_last4: "4081",
  card_brand: "visa",
  ends_at: "2026-12-04T12:00:00Z",
  ...o,
});

const db = {
  due: [] as Record<string, unknown>[],
  stuck: [] as Record<string, unknown>[],
  byRef: null as Record<string, unknown> | null,
  claim: { ok: true, reference: REF } as Record<string, unknown>,
  finishAnswer: { ok: true } as Record<string, unknown>,
  rpcs: [] as [string, Record<string, unknown>][],
  reminders: [] as Record<string, unknown>[],
  reminderClaims: true,
  updates: [] as [string, Record<string, unknown>, [string, unknown][]][],
};
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      db.rpcs.push([name, args]);
      if (name === "claim_trial_conversion") return { data: db.claim, error: null };
      if (name === "finish_trial_conversion") return { data: db.finishAnswer, error: null };
      return { data: null, error: null };
    },
    from: (table: string) => ({
      select: (cols: string) => {
        if (table !== "pro_trials") throw new Error(table);
        let status = "";
        const reminder = cols === "id, user_id, ends_at";
        const q: Record<string, unknown> = {};
        q.eq = (col: string, v: string) => {
          if (col === "status") status = v;
          if (col === "conversion_reference") return { maybeSingle: async () => ({ data: db.byRef, error: null }) };
          return q;
        };
        for (const m of ["lte", "order", "is", "gt"]) q[m] = () => q;
        q.limit = async () => ({ data: reminder ? db.reminders : status === "active" ? db.due : db.stuck, error: null });
        return q;
      },
      update: (patch: Record<string, unknown>) => {
        const filters: [string, unknown][] = [];
        const q: Record<string, unknown> = {};
        q.eq = (c: string, v: unknown) => (filters.push([c, v]), filters.length === 2 && table === "subscriptions" ? Promise.resolve(db.updates.push([table, patch, filters])) : q);
        q.is = (c: string, v: unknown) => (filters.push([c, v]), q);
        q.select = async () => (db.updates.push([table, patch, filters]), { data: db.reminderClaims ? [{ id: 1 }] : [], error: null });
        return q;
      },
    }),
  }),
}));
vi.mock("@/lib/paystack/config", () => ({ getPaystackConfig: async () => ({ planPro: "PLN_pro" }) }));
const alerts: [string, Record<string, unknown>][] = [];
const told: [string, string, unknown][] = [];
vi.mock("./member-notify", () => ({
  remindTrialCharge: async (u: string, id: string, t: unknown) => void told.push(["remind", u, t]),
  tellTrialConverted: async (u: string, id: string, t: unknown) => void told.push(["converted", u, t]),
  tellTrialChargeFailed: async (u: string, id: string, needs: boolean) => void told.push(["failed", u, needs]),
}));
vi.mock("./notify", () => ({ scheduleTrialAlert: (k: string, f: Record<string, unknown>) => void alerts.push([k, f]) }));
const funding: unknown[] = [];
vi.mock("@/lib/admin/funding-alerts", () => ({ queueFundingAlert: async (a: unknown) => void funding.push(a) }));
let verifyAnswer: { ok: true; tx: Record<string, unknown> } | { ok: false; notFound: boolean } = { ok: false, notFound: true };
vi.mock("./paystack", () => ({
  trialPaystackKey: async () => ({ ok: true, mode: "live", key: "sk_live_x" }),
  readTrialPlan: async () => ({ amountMinor: 150000, currency: "NGN", interval: "monthly" }),
  fetchTrialTransaction: async () => verifyAnswer,
}));

type Reply = { http: number; json: unknown } | "throw";
const paystack = { charges: [] as Record<string, unknown>[], subs: [] as Record<string, unknown>[], charge: { http: 200, json: {} } as Reply, sub: { http: 200, json: { status: true, data: { subscription_code: "SUB_1", email_token: "tok_1" } } } as Reply };
const okCharge = (o: Record<string, unknown> = {}) => ({ http: 200, json: { status: true, data: { status: "success", amount: 150000, currency: "NGN", paid_at: "2026-12-04T12:05:00Z", ...o } } });
vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
  const body = JSON.parse(init.body) as Record<string, unknown>;
  const reply = url.endsWith("/transaction/charge_authorization") ? (paystack.charges.push(body), paystack.charge) : (paystack.subs.push(body), paystack.sub);
  if (reply === "throw") throw new Error("network");
  return { status: reply.http, json: async () => reply.json };
});

const c = await import("./conversion");

beforeEach(() => {
  db.due = [row()];
  db.stuck = [];
  db.byRef = null;
  db.claim = { ok: true, reference: REF };
  db.finishAnswer = { ok: true };
  db.rpcs = [];
  db.reminders = [];
  db.reminderClaims = true;
  told.length = 0;
  db.updates = [];
  alerts.length = 0;
  funding.length = 0;
  paystack.charges = [];
  paystack.subs = [];
  paystack.charge = okCharge();
  paystack.sub = { http: 200, json: { status: true, data: { subscription_code: "SUB_1", email_token: "tok_1" } } };
  verifyAnswer = { ok: false, notFound: true };
});

const finish = () => db.rpcs.filter(([n]) => n === "finish_trial_conversion").map(([, a]) => a);

describe("rules", () => {
  it("one plan interval: months on the calendar, weeks and days exactly", () => {
    expect(c.addPlanInterval(new Date("2026-01-31T10:00:00Z"), "monthly").toISOString()).toBe("2026-03-03T10:00:00.000Z");
    expect(c.addPlanInterval(new Date("2026-12-04T12:00:00Z"), "monthly").toISOString()).toBe("2027-01-04T12:00:00.000Z");
    expect(c.addPlanInterval(new Date("2026-12-04T12:00:00Z"), "quarterly").toISOString()).toBe("2027-03-04T12:00:00.000Z");
    expect(c.addPlanInterval(new Date("2026-12-04T12:00:00Z"), "annually").toISOString()).toBe("2027-12-04T12:00:00.000Z");
    expect(c.addPlanInterval(new Date("2026-12-04T12:00:00Z"), "weekly").toISOString()).toBe("2026-12-11T12:00:00.000Z");
  });
  it("the charge body: the plan's price and currency, our ONE reference, the saved card, our purpose", () => {
    expect(c.conversionChargeBody({ email: "m@x", authorizationCode: "AUTH_1", price: { amountMinor: 150000, currency: "NGN" }, reference: REF, userId: "u", trialId: "t" })).toEqual({
      email: "m@x",
      amount: 150000,
      currency: "NGN",
      authorization_code: "AUTH_1",
      reference: REF,
      metadata: { purpose: "frenz_pro_trial_conversion", user_id: "u", trial_id: "t", site_plan: "pro" },
    });
  });
  it("reading Paystack's answer: only a success OF THE PLAN'S AMOUNT is success", () => {
    const p = { amountMinor: 150000, currency: "NGN" };
    expect(c.readChargeAnswer(200, okCharge().json as Record<string, unknown>, p).kind).toBe("success");
    expect(c.readChargeAnswer(200, okCharge({ amount: 100 }).json as Record<string, unknown>, p)).toEqual({ kind: "failed", reason: "amount_mismatch" });
    expect(c.readChargeAnswer(200, { status: true, data: { status: "failed", gateway_response: "Insufficient Funds" } }, p)).toEqual({ kind: "failed", reason: "Insufficient Funds" });
    expect(c.readChargeAnswer(200, { status: true, data: { status: "send_otp" } }, p)).toEqual({ kind: "action_required", reason: "send_otp" });
    expect(c.readChargeAnswer(200, { status: true, data: { status: "pending" } }, p)).toEqual({ kind: "unknown" });
    expect(c.readChargeAnswer(400, { status: false, message: "Duplicate Transaction Reference" }, p)).toEqual({ kind: "duplicate" });
    expect(c.readChargeAnswer(400, { status: false, message: "Invalid authorization code" }, p).kind).toBe("failed");
    expect(c.readChargeAnswer(502, null, p)).toEqual({ kind: "unknown" });
  });
});

describe("🔴 the sweep charges a due trial ONCE", () => {
  it("success: charged at the Pro price → converted for one month → renewals scheduled on the same card from that date", async () => {
    const out = await c.convertDueTrials();
    expect(out).toMatchObject({ due: 1, converted: 1, failed: 0, pending: 0 });
    expect(db.rpcs[0]).toEqual(["claim_trial_conversion", { p_trial: TRIAL_ID }]);
    expect(paystack.charges).toHaveLength(1);
    expect(paystack.charges[0]).toMatchObject({ amount: 150000, currency: "NGN", reference: REF, authorization_code: "AUTH_secret_code", email: "m@example.com" });
    expect(finish()).toEqual([expect.objectContaining({ p_outcome: "success", p_amount_minor: 150000, p_currency: "NGN", p_paid_at: "2026-12-04T12:05:00.000Z", p_period_end: "2027-01-04T12:05:00.000Z" })]);
    expect(paystack.subs).toEqual([{ customer: "CUS_1", plan: "PLN_pro", authorization: "AUTH_secret_code", start_date: "2027-01-04T12:05:00.000Z" }]);
    expect(db.updates).toEqual([["subscriptions", expect.objectContaining({ subscription_ref: "SUB_1", email_token: "tok_1", customer_ref: "CUS_1" }), [["user_id", "member-1"], ["provider", "paystack"]]]]);
    expect(alerts.map(([k]) => k)).toEqual(["converted"]);
    expect(told).toEqual([["converted", "member-1", { amount: { amountMinor: 150000, currency: "NGN" }, interval: "monthly", periodEnd: "2027-01-04T12:05:00.000Z" }]]);
    expect(funding).toEqual([expect.objectContaining({ reference: REF, purpose: "site_subscription", itemId: "pro", amountMinor: 150000 })]);
  });
  it("🔒 the saved card's authorization code never reaches an alert", async () => {
    await c.convertDueTrials();
    expect(JSON.stringify(alerts)).not.toContain("AUTH_secret_code");
  });
  it("a trial the database will not claim (cancelled, already holds a plan, not due) is NEVER charged", async () => {
    db.claim = { ok: false, reason: "cancelled" };
    const out = await c.convertDueTrials();
    expect(paystack.charges).toHaveLength(0);
    expect(finish()).toHaveLength(0);
    expect(out.converted).toBe(0);
  });
  it("nothing due → no Paystack call at all", async () => {
    db.due = [];
    expect(await c.convertDueTrials()).toMatchObject({ due: 0 });
    expect(paystack.charges).toHaveLength(0);
  });
  it("declined → recorded as failed (Pro ends at the trial end), admins told, no renewal set up", async () => {
    paystack.charge = { http: 200, json: { status: true, data: { status: "failed", gateway_response: "Declined" } } };
    expect(await c.convertDueTrials()).toMatchObject({ failed: 1 });
    expect(finish()).toEqual([expect.objectContaining({ p_outcome: "failed", p_reason: "Declined" })]);
    expect(paystack.subs).toHaveLength(0);
    expect(alerts.map(([k]) => k)).toEqual(["conversion_failed"]);
    expect(told).toEqual([["failed", "member-1", false]]);
  });
  it("the bank asks for OTP / 3-D Secure → action_required, the member subscribes themselves", async () => {
    paystack.charge = { http: 200, json: { status: true, data: { status: "send_otp" } } };
    expect(await c.convertDueTrials()).toMatchObject({ actionRequired: 1 });
    expect(finish()).toEqual([expect.objectContaining({ p_outcome: "action_required" })]);
  });
  it("🔴 no answer (network down) → nothing recorded, left converting for the resolver — never a second charge here", async () => {
    paystack.charge = "throw";
    expect(await c.convertDueTrials()).toMatchObject({ pending: 1 });
    expect(paystack.charges).toHaveLength(1);
    expect(finish()).toHaveLength(0);
  });
  it("🔴 Paystack says the reference was already used → settled from Paystack's record, NOT charged again", async () => {
    paystack.charge = { http: 400, json: { status: false, message: "Duplicate Transaction Reference" } };
    verifyAnswer = { ok: true, tx: { reference: REF, status: "success", amount: 150000, currency: "NGN", metadata: { trial_id: TRIAL_ID } } };
    expect(await c.convertDueTrials()).toMatchObject({ converted: 1 });
    expect(paystack.charges).toHaveLength(1);
  });
  it("🔴 renewals refused by Paystack → the paid month still ENDS on its date (never Pro for free), admins told", async () => {
    paystack.sub = { http: 400, json: { status: false, message: "Invalid customer" } };
    await c.convertDueTrials();
    expect(db.updates).toEqual([["subscriptions", expect.objectContaining({ cancel_at_period_end: true }), [["user_id", "member-1"], ["provider", "paystack"]]]]);
    expect(alerts.map(([k]) => k)).toEqual(["renewal_failed", "converted"]);
  });
  it("finish says it was already converted (the webhook won) → no second renewal, no second alert", async () => {
    db.finishAnswer = { ok: true, already: true };
    expect(await c.convertDueTrials()).toMatchObject({ converted: 1 });
    expect(paystack.subs).toHaveLength(0);
    expect(alerts).toHaveLength(0);
  });
});

describe("🔴 resolving an unanswered charge (the SAME reference, never a new one)", () => {
  beforeEach(() => {
    db.due = [];
    db.stuck = [row({ status: "converting", conversion_reference: REF, conversion_attempted_at: "2026-12-04T12:00:00Z" })];
  });
  it("Paystack has it as success → settled, NOT charged again", async () => {
    verifyAnswer = { ok: true, tx: { reference: REF, status: "success", amount: 150000, currency: "NGN", metadata: { trial_id: TRIAL_ID } } };
    expect(await c.convertDueTrials()).toMatchObject({ converted: 1 });
    expect(paystack.charges).toHaveLength(0);
  });
  it("Paystack never created it → charged with the same reference", async () => {
    verifyAnswer = { ok: false, notFound: true };
    await c.convertDueTrials();
    expect(paystack.charges).toEqual([expect.objectContaining({ reference: REF })]);
  });
  it("Paystack unreachable → left alone", async () => {
    verifyAnswer = { ok: false, notFound: false };
    expect(await c.convertDueTrials()).toMatchObject({ pending: 1 });
    expect(paystack.charges).toHaveLength(0);
    expect(finish()).toHaveLength(0);
  });
  it("a record for ANOTHER trial under that reference is never trusted", async () => {
    verifyAnswer = { ok: true, tx: { reference: REF, status: "success", amount: 150000, currency: "NGN", metadata: { trial_id: "someone-else" } } };
    expect(await c.convertDueTrials()).toMatchObject({ pending: 1 });
    expect(finish()).toHaveLength(0);
  });
});

describe("the reminder the day before the charge (D8)", () => {
  it("every active trial ending within 24 h is reminded ONCE with the plan's real price and the charge date", async () => {
    db.reminders = [{ id: TRIAL_ID, user_id: "member-1", ends_at: "2026-12-04T12:00:00Z" }];
    expect(await c.sendTrialReminders()).toEqual({ due: 1, sent: 1 });
    expect(told).toEqual([["remind", "member-1", { chargeAt: "2026-12-04T12:00:00Z", price: { amountMinor: 150000, currency: "NGN" }, interval: "monthly" }]]);
    expect(db.updates[0]![0]).toBe("pro_trials");
    expect(db.updates[0]![1]).toHaveProperty("reminder_sent_at");
  });
  it("another run already claimed it → not sent twice", async () => {
    db.reminders = [{ id: TRIAL_ID, user_id: "member-1", ends_at: "2026-12-04T12:00:00Z" }];
    db.reminderClaims = false;
    expect(await c.sendTrialReminders()).toEqual({ due: 1, sent: 0 });
    expect(told).toHaveLength(0);
  });
  it("nobody due → nothing sent, no Paystack call", async () => {
    expect(await c.sendTrialReminders()).toEqual({ due: 0, sent: 0 });
    expect(told).toHaveLength(0);
  });
});

describe("the charge's own webhook", () => {
  it("settles from Paystack's record of OUR reference", async () => {
    db.byRef = row({ status: "converting", conversion_reference: REF });
    verifyAnswer = { ok: true, tx: { reference: REF, status: "success", amount: 150000, currency: "NGN", metadata: { trial_id: TRIAL_ID } } };
    expect(await c.settleConversionFromWebhook(REF)).toBe("converted");
    expect(paystack.charges).toHaveLength(0);
  });
  it("already settled by the sweep, unknown or malformed references → ignored; Paystack unreachable → retry", async () => {
    db.byRef = row({ status: "converted", conversion_reference: REF });
    expect(await c.settleConversionFromWebhook(REF)).toBe("ignored");
    expect(await c.settleConversionFromWebhook("frenz_trialconv_nothex")).toBe("ignored");
    db.byRef = row({ status: "converting", conversion_reference: REF });
    verifyAnswer = { ok: false, notFound: false };
    expect(await c.settleConversionFromWebhook(REF)).toBe("retry");
  });
});
