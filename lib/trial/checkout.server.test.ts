import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/*
  Phase 4C: start → Paystack → the ONE shared verification → the atomic activation, with Paystack and the database
  scripted. Pins: who may start (pilot allowlist only, by session id), what is sent (pinned fee, card, NGN, no plan), what
  is believed (only Paystack's verify answer, in the right environment, for OUR reference, user and purpose), and that
  nothing is ever charged or granted twice.
*/
const REF = "frenz_trial_" + "b".repeat(32);
const state = {
  rows: [] as Record<string, unknown>[],
  rpcs: [] as { name: string; args: Record<string, unknown> }[],
  rpcAnswers: {} as Record<string, unknown>,
  updates: [] as { table: string; patch: Record<string, unknown>; filters: unknown[] }[],
  audits: [] as Record<string, unknown>[],
};
function q(table: string) {
  const filters: unknown[] = [];
  const chain: Record<string, unknown> = {};
  let patch: Record<string, unknown> | null = null;
  const rows = () =>
    table === "pro_trials"
      ? state.rows.filter((r) =>
          filters.every((f) => {
            const [m, a] = f as [string, unknown[]];
            if (m === "eq") return r[a[0] as string] === a[1];
            if (m === "not" && a[1] === "is" && a[2] === null) return r[a[0] as string] != null; // .not(col, "is", null)
            return true;
          }),
        )
      : [];
  for (const m of ["eq", "not", "in", "gte", "limit", "order", "range"]) chain[m] = (...a: unknown[]) => (filters.push([m, a]), chain);
  chain.select = () => chain;
  chain.update = (p: Record<string, unknown>) => ((patch = p), chain);
  chain.insert = async (row: Record<string, unknown>) => (table === "config_audit_log" && state.audits.push(row), { error: null });
  chain.upsert = async () => ({ error: null });
  chain.maybeSingle = async () => ({ data: table === "subscriptions" ? null : (rows()[0] ?? null), error: null });
  chain.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
    if (patch) state.updates.push({ table, patch, filters: [...filters] });
    return Promise.resolve({ data: patch ? rows() : rows(), error: null, count: rows().length }).then(res, rej);
  };
  return chain;
}
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => q(t),
    rpc: async (name: string, args: Record<string, unknown>) => (state.rpcs.push({ name, args }), { data: state.rpcAnswers[name] ?? null, error: null }),
  }),
}));
const config = { enabled: false, durationDays: 3, feeUsdCents: 10, ngnPerUsd: 2000, markets: ["NG"], notify: {}, pilot: { enabled: true, userIds: ["owner-1"] } };
vi.mock("./config", () => ({ getProTrialConfig: async () => config }));
vi.mock("./notify", () => ({ scheduleTrialAlert: () => undefined }));
vi.mock("@/lib/admin/funding-alerts", () => ({ queueFundingAlert: async () => undefined }));
vi.mock("@/lib/paystack/config", () => ({ getPaystackConfig: async () => ({ secretKey: "sk_live_x", planPro: "PLN_pro" }) }));

const ps = {
  key: { ok: true, mode: "live", key: "sk_live_x" } as Record<string, unknown>,
  inits: [] as Record<string, unknown>[],
  initAnswer: { ok: true, url: "https://checkout.paystack.com/abc" } as Record<string, unknown>,
  verifyCalls: [] as string[],
  tx: null as null | Record<string, unknown>,
  notFound: false,
};
vi.mock("./paystack", async (orig) => {
  const real = await orig<typeof import("./paystack")>();
  return {
    ...real,
    trialPaystackKey: async () => ps.key,
    initializeTrialCharge: async (_k: string, o: Parameters<typeof real.trialInitializeBody>[0]) => (ps.inits.push(real.trialInitializeBody(o)), ps.initAnswer),
    fetchTrialTransaction: async (_k: string, ref: string) => (ps.verifyCalls.push(ref), ps.tx ? { ok: true, tx: ps.tx } : { ok: false, notFound: ps.notFound }),
    readTrialPlan: async () => ({ amountMinor: 150_000, currency: "NGN", interval: "monthly" }),
  };
});

const engine = await import("./engine");
engine.__setTrialAlertForTests(() => undefined);

const paid = (o: Record<string, unknown> = {}) => ({
  id: 77, domain: "live", status: "success", reference: REF, amount: 20_000, currency: "NGN", channel: "card",
  metadata: { purpose: "frenz_pro_trial", user_id: "owner-1", trial_reference: REF }, customerCode: "CUS_1", customerEmail: "o@example.com",
  authorization: { code: "AUTH_live_secret", reusable: true, last4: "4081", brand: "visa", country: "NG", signature: "SIG", channel: "card" }, ...o,
});

beforeEach(() => {
  state.rows = [{ id: "t1", user_id: "owner-1", status: "initiated", reference: REF, ends_at: null, created_at: new Date().toISOString() }];
  state.rpcs = [];
  state.rpcAnswers = { begin_pro_trial_attempt: { ok: true }, activate_pro_trial: { ok: true, id: "t1", ends_at: "2026-12-04T12:00:00Z" } };
  state.updates = [];
  state.audits = [];
  Object.assign(config, { enabled: false, pilot: { enabled: true, userIds: ["owner-1"] } });
  ps.key = { ok: true, mode: "live", key: "sk_live_x" };
  ps.inits = [];
  ps.initAnswer = { ok: true, url: "https://checkout.paystack.com/abc" };
  ps.verifyCalls = [];
  ps.tx = null;
  ps.notFound = false;
});

describe("🔴 starting the card check — owner-only pilot", () => {
  it("an ordinary member (not on the allowlist) is refused and NOTHING is called", async () => {
    const out = await engine.startTrialCheckout({ id: "member-9", email: "m@example.com" }, "NG", "https://frenzsave.com");
    expect(out).toEqual({ ok: false, reason: "not_available", status: 403 });
    expect(state.rpcs).toHaveLength(0);
    expect(ps.inits).toHaveLength(0);
  });
  it("the pilot shutdown switch stops new attempts at once, even for the owner", async () => {
    config.pilot = { enabled: false, userIds: ["owner-1"] };
    expect((await engine.startTrialCheckout({ id: "owner-1", email: "o@example.com" }, "NG", "https://x")).ok).toBe(false);
    expect(ps.inits).toHaveLength(0);
  });
  it("owner 12-01: the admin switch \"Offer the trial to everyone\" opens it to ANY member (no pilot needed)", async () => {
    config.enabled = true;
    config.pilot = { enabled: false, userIds: [] };
    expect((await engine.startTrialCheckout({ id: "member-9", email: "m@example.com" }, "NG", "https://x")).ok).toBe(true);
    config.enabled = false;
    expect((await engine.startTrialCheckout({ id: "member-10", email: "n@example.com" }, "NG", "https://x")).ok).toBe(false);
  });
  it("outside Nigeria → refused (D2), nothing initialized", async () => {
    expect((await engine.startTrialCheckout({ id: "owner-1", email: "o@example.com" }, "US", "https://x")).ok).toBe(false);
    expect(ps.inits).toHaveLength(0);
  });
  it("no key of the right kind → 503, the attempt is never even written", async () => {
    ps.key = { ok: false, mode: "live", reason: "not_a_live_key" };
    expect(await engine.startTrialCheckout({ id: "owner-1", email: "o@example.com" }, "NG", "https://x")).toEqual({ ok: false, reason: "payments_unavailable", status: 503 });
    expect(state.rpcs).toHaveLength(0);
  });
  it("the owner: the attempt is written FIRST, then ₦200 card-only with no plan, back to /account/plan", async () => {
    const out = await engine.startTrialCheckout({ id: "owner-1", email: "o@example.com" }, "NG", "https://frenzsave.com");
    expect(out).toEqual({ ok: true, url: "https://checkout.paystack.com/abc" });
    expect(state.rpcs[0]!.name).toBe("begin_pro_trial_attempt");
    expect(ps.inits).toHaveLength(1);
    expect(ps.inits[0]).toMatchObject({ amount: 20_000, currency: "NGN", channels: ["card"], callback_url: "https://frenzsave.com/account/plan", metadata: { purpose: "frenz_pro_trial", user_id: "owner-1" } });
    expect(ps.inits[0]).not.toHaveProperty("plan");
    expect(state.audits.map((a) => a.action)).toContain("attempt_started");
  });
  it("a refused initialize closes the attempt (no lock left behind); an unknown outcome leaves it open (no second checkout)", async () => {
    ps.initAnswer = { ok: false, definite: true };
    expect((await engine.startTrialCheckout({ id: "owner-1", email: "o@example.com" }, "NG", "https://x")).ok).toBe(false);
    expect(state.updates.some((u) => u.patch.status === "failed" && u.patch.failure_reason === "init_refused")).toBe(true);
    state.updates = [];
    ps.initAnswer = { ok: false, definite: false };
    expect(await engine.startTrialCheckout({ id: "owner-1", email: "o@example.com" }, "NG", "https://x")).toEqual({ ok: false, reason: "provider_unknown", status: 503 });
    expect(state.updates).toHaveLength(0);
  });
  it("an open attempt is verified first — a duplicate tap never opens a second checkout", async () => {
    state.rpcAnswers.begin_pro_trial_attempt = { ok: false, reason: "open_attempt", reference: REF };
    ps.tx = paid({ status: "ongoing" });
    expect(await engine.startTrialCheckout({ id: "owner-1", email: "o@example.com" }, "NG", "https://x")).toEqual({ ok: false, reason: "open_attempt", status: 409 });
    expect(ps.inits).toHaveLength(0);
    expect(ps.verifyCalls).toEqual([REF]);
  });
});

describe("🔴 the ONE verification (webhook + return page)", () => {
  it("a successful, reusable card payment for OUR reference, user and purpose activates — through activate_pro_trial", async () => {
    ps.tx = paid();
    expect(await engine.verifyAndActivateTrial(REF, "owner-1")).toEqual({ outcome: "active", endsAt: "2026-12-04T12:00:00Z" });
    const a = state.rpcs.find((r) => r.name === "activate_pro_trial")!.args;
    expect(a).toMatchObject({ p_reference: REF, p_txn_id: 77, p_amount_minor: 20_000, p_currency: "NGN", p_channel: "card", p_reusable: true, p_duration_days: 3 });
    expect(state.audits.map((x) => x.action)).toContain("trial_activated");
    expect(JSON.stringify(state.audits)).not.toContain("AUTH_live_secret");
  });
  it("another member's reference is FORBIDDEN on the return page and nothing is asked of Paystack", async () => {
    expect(await engine.verifyAndActivateTrial(REF, "member-9")).toEqual({ outcome: "forbidden" });
    expect(ps.verifyCalls).toHaveLength(0);
  });
  it("not our reference format / unknown reference → nothing", async () => {
    expect((await engine.verifyAndActivateTrial("T123456", "owner-1")).outcome).toBe("unknown");
    state.rows = [];
    expect((await engine.verifyAndActivateTrial(REF, "owner-1")).outcome).toBe("unknown");
  });
  it("an already-activated trial (a reload, a duplicate webhook) is answered from our row — no second Paystack read, no second activation", async () => {
    state.rows[0]!.status = "active";
    state.rows[0]!.ends_at = "2026-12-04T12:00:00Z";
    expect(await engine.verifyAndActivateTrial(REF, null)).toEqual({ outcome: "active", endsAt: "2026-12-04T12:00:00Z" });
    expect(ps.verifyCalls).toHaveLength(0);
    expect(state.rpcs).toHaveLength(0);
  });
  it("🔴 wrong environment, wrong reference or wrong metadata NEVER grants Pro (no activation call)", async () => {
    for (const bad of [paid({ domain: "test" }), paid({ reference: "frenz_trial_" + "c".repeat(32) }), paid({ metadata: { purpose: "frenz_pro_trial", user_id: "member-9", trial_reference: REF } }), paid({ metadata: { purpose: "frenz_site_plan", user_id: "owner-1", trial_reference: REF } })]) {
      ps.tx = bad;
      expect((await engine.verifyAndActivateTrial(REF, null)).outcome).toBe("refused");
    }
    expect(state.rpcs.filter((r) => r.name === "activate_pro_trial")).toHaveLength(0);
  });
  it("wrong amount / currency: the database function refuses and nothing is granted", async () => {
    ps.tx = paid({ amount: 19_999 });
    state.rpcAnswers.activate_pro_trial = { ok: false, reason: "amount_mismatch" };
    expect(await engine.verifyAndActivateTrial(REF, null)).toEqual({ outcome: "refused", reason: "amount_mismatch" });
  });
  it("a non-reusable card → not_reusable (eligibility kept, the fee kept per D5)", async () => {
    ps.tx = paid({ authorization: { ...paid().authorization, reusable: false } });
    state.rpcAnswers.activate_pro_trial = { ok: false, reason: "not_reusable" };
    expect((await engine.verifyAndActivateTrial(REF, "owner-1")).outcome).toBe("not_reusable");
    expect(state.rpcs.find((r) => r.name === "activate_pro_trial")!.args.p_reusable).toBe(false);
  });
  it("a bank / transfer payment is never treated as card", async () => {
    ps.tx = paid({ channel: "bank_transfer" });
    state.rpcAnswers.activate_pro_trial = { ok: false, reason: "not_reusable" };
    await engine.verifyAndActivateTrial(REF, null);
    expect(state.rpcs.find((r) => r.name === "activate_pro_trial")!.args.p_channel).toBe("bank_transfer");
  });
  it("failed / abandoned close the attempt with NO trial consumed; pending changes nothing", async () => {
    ps.tx = paid({ status: "failed" });
    expect((await engine.verifyAndActivateTrial(REF, "owner-1")).outcome).toBe("failed");
    expect(state.updates.some((u) => u.patch.status === "failed")).toBe(true);
    state.updates = [];
    ps.tx = paid({ status: "abandoned" });
    expect((await engine.verifyAndActivateTrial(REF, "owner-1")).outcome).toBe("abandoned");
    state.updates = [];
    ps.tx = paid({ status: "ongoing" });
    expect((await engine.verifyAndActivateTrial(REF, "owner-1")).outcome).toBe("pending");
    expect(state.updates).toHaveLength(0);
    expect(state.rpcs.filter((r) => r.name === "activate_pro_trial")).toHaveLength(0);
  });
  it("Paystack unreachable → retry (the webhook answers 500 and Paystack redelivers); never a second charge", async () => {
    ps.tx = null;
    ps.notFound = false;
    expect((await engine.verifyAndActivateTrial(REF, null)).outcome).toBe("retry");
  });
});

describe("the offer and the status (only inside the pilot)", () => {
  it("the owner on the pilot gets the offer with the EXISTING Pro plan's own price and interval", async () => {
    const o = await engine.getTrialOfferFor("owner-1", "NG");
    expect(o).toMatchObject({ durationDays: 3, fee: { amountMinor: 20_000, currency: "NGN" }, subscription: { amountMinor: 150_000, currency: "NGN" }, interval: "monthly" });
  });
  it("anyone else gets nothing", async () => {
    expect(await engine.getTrialOfferFor("member-9", "NG")).toBeNull();
  });
});
