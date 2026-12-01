import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
let liveSecret = "sk_live_abcdefghijklmnop";
vi.mock("@/lib/paystack/config", () => ({ getPaystackConfig: async () => ({ secretKey: liveSecret, publicKey: "", planPro: "PLN_pro", planBusiness: "", mode: "live" }) }));

const { PRO_TRIAL_PURPOSE, readTrialTransaction, trialInitializeBody, trialPaystackKey, trialPaystackMode } = await import("./paystack");

describe("🔴 the trial's card-check charge", () => {
  const body = trialInitializeBody({ email: "m@example.com", amountKobo: 20_000, reference: "frenz_trial_" + "a".repeat(32), callbackUrl: "https://frenzsave.com/account/plan", userId: "u1" });
  it("is ₦ (kobo), card ONLY, with our reference and purpose", () => {
    expect(body).toEqual({
      email: "m@example.com",
      amount: 20_000,
      currency: "NGN",
      reference: "frenz_trial_" + "a".repeat(32),
      callback_url: "https://frenzsave.com/account/plan",
      channels: ["card"],
      metadata: { purpose: PRO_TRIAL_PURPOSE, user_id: "u1", trial_reference: "frenz_trial_" + "a".repeat(32) },
    });
  });
  it("carries NO subscription plan code (it can never start a subscription)", () => {
    expect(Object.keys(body)).not.toContain("plan");
    expect(JSON.stringify(body)).not.toMatch(/PLN_|"plan"/);
  });
});

describe("🔴 which key: never a substitute", () => {
  it("live is the default mode; test only when PRO_TRIAL_PAYSTACK_MODE=test", () => {
    expect(trialPaystackMode({})).toBe("live");
    expect(trialPaystackMode({ PRO_TRIAL_PAYSTACK_MODE: "test" })).toBe("test");
  });
  it("test mode without a test key STOPS — it never falls back to the live key", async () => {
    expect(await trialPaystackKey({ PRO_TRIAL_PAYSTACK_MODE: "test" })).toEqual({ ok: false, mode: "test", reason: "missing_test_key" });
  });
  it("test mode refuses a live key given as the test key", async () => {
    expect(await trialPaystackKey({ PRO_TRIAL_PAYSTACK_MODE: "test", PAYSTACK_TEST_SECRET_KEY: "sk_live_xxx" })).toEqual({ ok: false, mode: "test", reason: "not_a_test_key" });
    expect((await trialPaystackKey({ PRO_TRIAL_PAYSTACK_MODE: "test", PAYSTACK_TEST_SECRET_KEY: "sk_test_xxx" })).ok).toBe(true);
  });
  it("live mode refuses a test key or none", async () => {
    liveSecret = "sk_test_oops";
    expect(await trialPaystackKey({})).toEqual({ ok: false, mode: "live", reason: "not_a_live_key" });
    liveSecret = "";
    expect(await trialPaystackKey({})).toEqual({ ok: false, mode: "live", reason: "missing_live_key" });
    liveSecret = "sk_live_abcdefghijklmnop";
    expect((await trialPaystackKey({})).ok).toBe(true);
  });
});

describe("reading Paystack's verify answer", () => {
  it("takes metadata as an object or a JSON string, and the authorization's reusable flag only when it is exactly true", () => {
    const tx = readTrialTransaction({ id: 9, domain: "live", status: "success", reference: "r", amount: 20000, currency: "ngn", channel: "card", metadata: JSON.stringify({ purpose: "frenz_pro_trial", user_id: "u1" }), customer: { customer_code: "CUS_1", email: "m@example.com" }, authorization: { authorization_code: "AUTH_x", reusable: "true", last4: "4081", brand: "visa", country_code: "NG", signature: "SIG", channel: "card" } });
    expect(tx.metadata).toEqual({ purpose: "frenz_pro_trial", user_id: "u1" });
    expect(tx.currency).toBe("NGN");
    expect(tx.authorization.reusable).toBe(false);
    expect(readTrialTransaction({ authorization: { reusable: true } }).authorization.reusable).toBe(true);
  });
});
