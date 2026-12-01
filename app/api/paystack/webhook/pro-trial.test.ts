import { createHmac } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void Promise.resolve().then(fn) }));

/*
  The Pro free trial in the REAL Paystack webhook route (Phase 4C). The signature check is the real legacy HMAC-SHA512
  over the raw body with the (mocked) secret; the trial engine, the event log and the generic sync are recorded.
*/
const SECRET = "sk_live_webhook_secret_for_tests";
vi.mock("@/lib/paystack/config", () => ({ getPaystackConfig: async () => ({ secretKey: SECRET, publicKey: "", planPro: "PLN_pro", planBusiness: "PLN_biz", mode: "live" }) }));
const calls = { verify: [] as (string | null)[][], sync: [] as string[], claims: [] as string[], marks: [] as string[], alerts: [] as string[] };
let claimAnswer: "new" | "retry" | "done" | "unavailable" = "new";
let verifyAnswer: { outcome: string } = { outcome: "active" };
vi.mock("@/lib/trial/engine", () => ({ verifyAndActivateTrial: async (ref: string, u: string | null) => (calls.verify.push([ref, u]), verifyAnswer) }));
let conversionOut = "converted";
const conversionCalls: string[] = [];
vi.mock("@/lib/trial/conversion", () => ({ PRO_TRIAL_CONVERSION_PURPOSE: "frenz_pro_trial_conversion", settleConversionFromWebhook: async (ref: string) => (conversionCalls.push(ref), conversionOut) }));
vi.mock("@/lib/trial/notify", () => ({ scheduleTrialAlert: (kind: string) => void calls.alerts.push(kind) }));
vi.mock("@/lib/paystack/sync", () => ({ syncPaystackEvent: async (e: string) => void calls.sync.push(e) }));
vi.mock("@/lib/paystack/site-plan-verify", () => ({ activateSitePlanFromReference: async () => ({ ok: false, reason: "test" }) }));
vi.mock("@/lib/ai/credits/paystack", () => ({ isAiPlanEvent: async () => false }));
vi.mock("@/lib/landing/settings", () => ({ getLandingSettings: async () => ({ frenzAiCurrency: "USD", frenzAiPlans: {} }) }));
vi.mock("@/lib/payments/events", () => ({
  claimProviderEvent: async (_p: string, key: string) => (calls.claims.push(`loose:${key}`), claimAnswer === "unavailable" ? "new" : claimAnswer),
  claimProviderEventStrict: async (_p: string, key: string) => (calls.claims.push(`strict:${key}`), claimAnswer),
  markProviderEvent: async (_p: string, key: string, outcome: string) => void calls.marks.push(`${key}=${outcome}`),
}));
vi.mock("@/lib/ai/wallet/topup-reversals", () => ({ handlePaystackTopupReversal: async () => null }));
vi.mock("@/lib/ads-platform/payment-server", () => ({ handlePaystackAdCharge: async () => "x", handlePaystackAdReversal: async () => null }));
vi.mock("@/lib/coin/deposits", () => ({ coinDepositProviderOf: () => null, notePaystackCoinDepositEvent: async () => true, settleCoinDeposit: async () => ({ kind: "done" }) }));

const { POST } = await import("./route");
const { verifyPaystackSignature } = await import("@/lib/paystack/paystack");

const REF = "frenz_trial_" + "d".repeat(32);
const sign = (body: string, secret = SECRET) => createHmac("sha512", secret).update(body).digest("hex");
const deliver = (payload: unknown, signature?: string | null) => {
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = { "content-type": "application/json" };
  const sig = signature === undefined ? sign(body) : signature;
  if (sig !== null) headers["x-paystack-signature"] = sig;
  return POST(new Request("https://frenzsave.com/api/paystack/webhook", { method: "POST", headers, body }));
};
const trialCharge = (o: Record<string, unknown> = {}) => ({ event: "charge.success", data: { reference: REF, amount: 20000, currency: "NGN", metadata: { purpose: "frenz_pro_trial", user_id: "owner-1", trial_reference: REF }, ...o } });

beforeEach(() => {
  for (const k of Object.keys(calls) as (keyof typeof calls)[]) calls[k] = [];
  claimAnswer = "new";
  verifyAnswer = { outcome: "active" };
  conversionOut = "converted";
  conversionCalls.length = 0;
});

describe("🔴 the legacy signature (kept exactly as it was)", () => {
  it("a valid HMAC-SHA512 of the raw body with the secret is accepted", async () => {
    const body = JSON.stringify({ a: 1 });
    expect(await verifyPaystackSignature(body, sign(body))).toBe(true);
  });
  it("a wrong secret, a changed body, a malformed or missing header is rejected", async () => {
    const body = JSON.stringify({ a: 1 });
    expect(await verifyPaystackSignature(body, sign(body, "sk_live_other"))).toBe(false);
    expect(await verifyPaystackSignature(JSON.stringify({ a: 2 }), sign(body))).toBe(false);
    expect(await verifyPaystackSignature(body, "not-hex")).toBe(false);
    expect(await verifyPaystackSignature(body, "t=1700000000,v1=whk_1:abc")).toBe(false); // the LEGACY check never accepts a new-format value (that header is verified on its own, below)
    expect(await verifyPaystackSignature(body, null)).toBe(false);
  });
  it("the route answers 400 and does NOTHING for a bad signature", async () => {
    const res = await deliver(trialCharge(), "0".repeat(128));
    expect(res.status).toBe(400);
    expect(calls.verify).toHaveLength(0);
    expect((await deliver(trialCharge(), null)).status).toBe(400);
  });
});

describe("🔴 trial-purpose routing", () => {
  it("a trial card-check charge goes to the ONE verification — never to the generic subscription sync", async () => {
    const res = await deliver(trialCharge());
    expect(res.status).toBe(200);
    expect(calls.verify).toEqual([[REF, null]]);
    expect(calls.claims).toEqual([`strict:charge.success:${REF}`]);
    expect(calls.marks).toEqual([`charge.success:${REF}=pro_trial:active`]);
    expect(calls.sync).toHaveLength(0);
  });
  it("a duplicate delivery is acknowledged and changes nothing", async () => {
    claimAnswer = "done";
    const res = await deliver(trialCharge());
    expect(await res.json()).toMatchObject({ duplicate: true });
    expect(calls.verify).toHaveLength(0);
    expect(calls.sync).toHaveLength(0);
  });
  it("a replay of an event already processed is the same duplicate (the strict claim, keyed by event + reference)", async () => {
    claimAnswer = "done";
    expect((await deliver(trialCharge())).status).toBe(200);
    expect(calls.verify).toHaveLength(0);
  });
  it("an event log that cannot be written → 500, so Paystack retries (never processed as new)", async () => {
    claimAnswer = "unavailable";
    expect((await deliver(trialCharge())).status).toBe(500);
    expect(calls.verify).toHaveLength(0);
  });
  it("Paystack / database unreachable during verification → 500 (retry), and the event is not marked done", async () => {
    verifyAnswer = { outcome: "retry" };
    expect((await deliver(trialCharge())).status).toBe(500);
    expect(calls.marks).toHaveLength(0);
  });
  it("a refused verification is final: acknowledged and recorded, never synced", async () => {
    verifyAnswer = { outcome: "refused" };
    expect((await deliver(trialCharge())).status).toBe(200);
    expect(calls.marks).toEqual([`charge.success:${REF}=pro_trial:refused`]);
    expect(calls.sync).toHaveLength(0);
  });
  it("a dispute on a trial charge raises an admin REVIEW alert only (D9) — no sync, no revocation", async () => {
    const res = await deliver({ event: "charge.dispute.create", data: { transaction: { reference: REF } } });
    expect(res.status).toBe(200);
    expect(calls.alerts).toEqual(["chargeback"]);
    expect(calls.sync).toHaveLength(0);
    expect(calls.verify).toHaveLength(0);
  });
});

describe("🔴 the automatic Pro charge after a trial (owner 12-01)", () => {
  const CONV = "frenz_trialconv_" + "e".repeat(32);
  const conv = () => ({ event: "charge.success", data: { reference: CONV, amount: 150000, currency: "NGN", metadata: { purpose: "frenz_pro_trial_conversion", user_id: "m1", trial_id: "t1", site_plan: "pro" } } });
  it("is settled by the conversion code (from the Paystack record), NEVER the generic sync or the site-plan branch", async () => {
    const res = await deliver(conv());
    expect(res.status).toBe(200);
    expect(conversionCalls).toEqual([CONV]);
    expect(calls.sync).toHaveLength(0);
    expect(calls.verify).toHaveLength(0);
    expect(calls.claims).toEqual([`strict:charge.success:${CONV}`]);
    expect(calls.marks).toEqual([`charge.success:${CONV}=pro_trial_conversion:converted`]);
  });
  it("duplicate → acknowledged, nothing settled twice; cannot settle yet → 500 so Paystack redelivers, not marked", async () => {
    claimAnswer = "done";
    expect(await (await deliver(conv())).json()).toMatchObject({ duplicate: true });
    expect(conversionCalls).toHaveLength(0);
    claimAnswer = "new";
    conversionOut = "retry";
    expect((await deliver(conv())).status).toBe(500);
    expect(calls.marks).toHaveLength(0);
  });
  it("an unsigned conversion event does nothing", async () => {
    expect((await deliver(conv(), null)).status).toBe(400);
    expect(conversionCalls).toHaveLength(0);
  });
});

describe("existing subscription events keep their behaviour", () => {
  it("a normal Pro subscription event still reaches the generic sync, not the trial", async () => {
    const res = await deliver({ event: "subscription.create", data: { plan: { plan_code: "PLN_pro" }, subscription_code: "SUB_1", customer: { customer_code: "CUS_1" } } });
    expect(res.status).toBe(200);
    expect(calls.sync).toEqual(["subscription.create"]);
    expect(calls.verify).toHaveLength(0);
  });
  it("a charge with ANOTHER purpose is never treated as a trial", async () => {
    await deliver({ event: "charge.success", data: { reference: "T999", metadata: { purpose: "frenz_site_plan", site_plan: "pro" }, plan: { plan_code: "PLN_pro" } } });
    expect(calls.verify).toHaveLength(0);
  });
});

/* ───────────── Phase 4C.1: the NEW `Paystack-Signature` header (locally generated fixtures, no Paystack call) ───────────── */

const WHSEC = "whsec_local_fixture_signing_secret_0123456789";
const nowS = () => Math.floor(Date.now() / 1000);
const v2sig = (body: string, t: number | string, secret = WHSEC) => createHmac("sha512", secret).update(`${t}.${body}`).digest("hex");
const v2header = (body: string, o: { t?: number; secret?: string; keyId?: string } = {}) => {
  const t = o.t ?? nowS();
  return `t=${t},v1=${o.keyId ?? "whk_1"}:${v2sig(body, t, o.secret)}`;
};
const deliverRaw = (body: string, headers: Record<string, string>) =>
  POST(new Request("https://frenzsave.com/api/paystack/webhook", { method: "POST", headers: { "content-type": "application/json", ...headers }, body }));
const { checkPaystackSignatureV2, parsePaystackSignatureHeader } = await import("@/lib/paystack/paystack");

describe("🔴 Paystack-Signature — the pure check", () => {
  const body = JSON.stringify({ event: "charge.success", data: { reference: "r" } });
  const NOW = 1_800_000_000_000;
  const T = NOW / 1000;
  it("a valid signature over `t.rawBody` with the FULL whsec_ secret passes and names its key id", () => {
    expect(checkPaystackSignatureV2(body, v2header(body, { t: T }), WHSEC, NOW)).toEqual({ ok: true, keyId: "whk_1" });
  });
  it("teeth: the secret WITHOUT its whsec_ prefix as the HMAC key does not match", () => {
    const stripped = `t=${T},v1=whk_1:${v2sig(body, T, WHSEC.slice("whsec_".length))}`;
    expect(checkPaystackSignatureV2(body, stripped, WHSEC, NOW)).toEqual({ ok: false, reason: "mismatch" });
  });
  it("a missing or non-whsec_ secret fails closed", () => {
    expect(checkPaystackSignatureV2(body, v2header(body, { t: T }), "", NOW)).toEqual({ ok: false, reason: "no_secret" });
    expect(checkPaystackSignatureV2(body, v2header(body, { t: T }), "whsec_", NOW)).toEqual({ ok: false, reason: "no_secret" });
    expect(checkPaystackSignatureV2(body, v2header(body, { t: T, secret: "sk_live_x" }), "sk_live_x", NOW)).toEqual({ ok: false, reason: "no_secret" });
  });
  it("300 s either way is the window: 300 passes, 301 is stale (past and future)", () => {
    expect(checkPaystackSignatureV2(body, v2header(body, { t: T - 300 }), WHSEC, NOW).ok).toBe(true);
    expect(checkPaystackSignatureV2(body, v2header(body, { t: T + 300 }), WHSEC, NOW).ok).toBe(true);
    expect(checkPaystackSignatureV2(body, v2header(body, { t: T - 301 }), WHSEC, NOW)).toEqual({ ok: false, reason: "stale" });
    expect(checkPaystackSignatureV2(body, v2header(body, { t: T + 301 }), WHSEC, NOW)).toEqual({ ok: false, reason: "stale" });
  });
  it("the parser is strict: t exactly once and digits only; every v1 is `keyId:128 lowercase hex`; unknown fields ignored", () => {
    const hex = "a".repeat(128);
    expect(parsePaystackSignatureHeader(`t=${T},v1=whk_1:${hex}`)).toEqual({ timestamp: T, v1: [["whk_1", hex]] });
    expect(parsePaystackSignatureHeader(`t=${T}, v0=zzz , v1=whk_1:${hex},foo=bar`)).toEqual({ timestamp: T, v1: [["whk_1", hex]] });
    for (const bad of [
      `v1=whk_1:${hex}`, // no t
      `t=,v1=whk_1:${hex}`,
      `t=12a,v1=whk_1:${hex}`,
      `t=1.5,v1=whk_1:${hex}`,
      `t=-5,v1=whk_1:${hex}`,
      `t=${T},t=${T},v1=whk_1:${hex}`, // repeated t
      `t=${T}`, // no v1
      `t=${T},v1=${hex}`, // no key id
      `t=${T},v1=:${hex}`,
      `t=${T},v1=whk_1:${hex.toUpperCase()}`,
      `t=${T},v1=whk_1:${hex.slice(1)}`,
      `t=${T},v1=whk_1:${hex}0`,
      `t=${T},v1=whk 1:${hex}`,
      `t=${T},v1=whk_1:${hex},v1=broken`, // one malformed v1 spoils the header
      `t=${T},garbage,v1=whk_1:${hex}`,
      "",
    ])
      expect(parsePaystackSignatureHeader(bad), bad).toBeNull();
  });
  it("secret rotation: several v1 entries — any one made with our secret passes; none → mismatch", () => {
    const other = v2sig(body, T, "whsec_the_previous_secret");
    expect(checkPaystackSignatureV2(body, `t=${T},v1=whk_old:${other},v1=whk_new:${v2sig(body, T)}`, WHSEC, NOW)).toEqual({ ok: true, keyId: "whk_new" });
    expect(checkPaystackSignatureV2(body, `t=${T},v1=whk_new:${v2sig(body, T)},v1=whk_old:${other}`, WHSEC, NOW)).toEqual({ ok: true, keyId: "whk_new" });
    expect(checkPaystackSignatureV2(body, `t=${T},v1=whk_old:${other},v1=whk_x:${"0".repeat(128)}`, WHSEC, NOW)).toEqual({ ok: false, reason: "mismatch" });
  });
  it("the timestamp is part of what is signed: the same signature under another t is refused", () => {
    expect(checkPaystackSignatureV2(body, `t=${T - 1},v1=whk_1:${v2sig(body, T)}`, WHSEC, NOW)).toEqual({ ok: false, reason: "mismatch" });
  });
});

describe("🔴 Paystack-Signature — the webhook route's decision", () => {
  beforeEach(() => {
    vi.stubEnv("PAYSTACK_WEBHOOK_SIGNING_SECRET", WHSEC);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  const body = JSON.stringify(trialCharge());

  it("a valid new-format signature is accepted and the trial goes to its ONE verification, never the generic sync", async () => {
    const res = await deliverRaw(body, { "paystack-signature": v2header(body) });
    expect(res.status).toBe(200);
    expect(calls.verify).toEqual([[REF, null]]);
    expect(calls.sync).toHaveLength(0);
  });
  it("an invalid signature (one hex digit changed) → 400, nothing processed", async () => {
    const h = v2header(body);
    const flipped = h.slice(0, -1) + (h.endsWith("0") ? "1" : "0");
    expect((await deliverRaw(body, { "paystack-signature": flipped })).status).toBe(400);
    expect(calls.verify).toHaveLength(0);
    expect(calls.claims).toHaveLength(0);
  });
  it("signed with the wrong signing secret → 400", async () => {
    expect((await deliverRaw(body, { "paystack-signature": v2header(body, { secret: "whsec_attacker" }) })).status).toBe(400);
    expect(calls.verify).toHaveLength(0);
  });
  it("🔴 the signing secret is not configured → 400 (fail closed), even though the header itself is correct", async () => {
    vi.stubEnv("PAYSTACK_WEBHOOK_SIGNING_SECRET", "");
    expect((await deliverRaw(body, { "paystack-signature": v2header(body) })).status).toBe(400);
    expect(calls.verify).toHaveLength(0);
  });
  it("missing timestamp, expired, too far in the future, malformed timestamp, malformed v1, empty → 400 each", async () => {
    const good = v2header(body).split(",")[1]!;
    for (const h of [
      good,
      v2header(body, { t: nowS() - 301 }),
      v2header(body, { t: nowS() + 301 }),
      `t=soon,${good}`,
      `t=${nowS()},v1=${v2sig(body, nowS())}`,
      "",
    ])
      expect((await deliverRaw(body, { "paystack-signature": h })).status, h.slice(0, 20)).toBe(400);
    expect(calls.verify).toHaveLength(0);
  });
  it("rotation: an extra v1 from another secret beside ours is accepted", async () => {
    const t = nowS();
    const h = `t=${t},v1=whk_old:${v2sig(body, t, "whsec_old")},v1=whk_new:${v2sig(body, t)}`;
    expect((await deliverRaw(body, { "paystack-signature": h })).status).toBe(200);
    expect(calls.verify).toHaveLength(1);
  });
  it("the RAW body is what is signed: whitespace / formatting changes break the signature", async () => {
    const pretty = JSON.stringify(trialCharge(), null, 2);
    expect((await deliverRaw(pretty, { "paystack-signature": v2header(pretty) })).status).toBe(200); // signed as sent → fine
    expect((await deliverRaw(body, { "paystack-signature": v2header(pretty) })).status).toBe(400); // same JSON, other bytes
    expect((await deliverRaw(`${body} `, { "paystack-signature": v2header(body) })).status).toBe(400);
    expect(calls.verify).toHaveLength(1);
  });
  it("🔴 new header present but INVALID + a VALID legacy header → 400: the legacy header is never a fallback", async () => {
    for (const bad of [v2header(body, { secret: "whsec_attacker" }), "garbage", "", v2header(body, { t: nowS() - 900 })]) {
      expect((await deliverRaw(body, { "paystack-signature": bad, "x-paystack-signature": sign(body) })).status).toBe(400);
    }
    vi.stubEnv("PAYSTACK_WEBHOOK_SIGNING_SECRET", "");
    expect((await deliverRaw(body, { "paystack-signature": v2header(body), "x-paystack-signature": sign(body) })).status).toBe(400);
    expect(calls.verify).toHaveLength(0);
  });
  it("new header absent + valid legacy → accepted (the period before Paystack switches the account over)", async () => {
    expect((await deliverRaw(body, { "x-paystack-signature": sign(body) })).status).toBe(200);
    expect(calls.verify).toHaveLength(1);
  });
  it("both headers absent → 400 (no unsigned webhook is ever accepted)", async () => {
    expect((await deliverRaw(body, {})).status).toBe(400);
    expect(calls.verify).toHaveLength(0);
  });
  it("both present and both valid → accepted on the NEW header", async () => {
    expect((await deliverRaw(body, { "paystack-signature": v2header(body), "x-paystack-signature": sign(body) })).status).toBe(200);
  });
  it("duplicates stay safe: a re-delivery the event log already holds changes nothing; a stale replay is refused at the door", async () => {
    claimAnswer = "done";
    const res = await deliverRaw(body, { "paystack-signature": v2header(body) });
    expect(await res.json()).toMatchObject({ duplicate: true });
    expect(calls.verify).toHaveLength(0);
    claimAnswer = "new";
    expect((await deliverRaw(body, { "paystack-signature": v2header(body, { t: nowS() - 3600 }) })).status).toBe(400);
    expect(calls.claims).toEqual([`strict:charge.success:${REF}`]);
  });
  it("🔒 a rejection logs only a reason code — never the secret, the signature or the body", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = v2header(body, { secret: "whsec_attacker" });
    await deliverRaw(body, { "paystack-signature": h });
    const logged = JSON.stringify(warn.mock.calls);
    warn.mockRestore();
    expect(logged).toContain("mismatch");
    expect(logged).not.toContain(WHSEC);
    expect(logged).not.toContain(h.split(":")[1]!.slice(0, 32));
    expect(logged).not.toContain(REF);
  });
});
