import { beforeEach, describe, expect, it, vi } from "vitest";

/* The Bachs webhook's bank-transfer branch (0357): a signed deposit into the virtual account is claimed by its event id
   and handed to the deposit handler; a duplicate does nothing; a failure asks Bachs to retry; a checkout payment never
   takes this path; a bad signature reads nothing. */

const state = vi.hoisted(() => ({ signed: true, claim: "new" as "new" | "done" | "retry" | "unavailable", outcome: "credited" as string, handled: [] as unknown[], marked: [] as string[] }));

vi.mock("@/lib/bachs/config", () => ({ bachsEnabled: () => true, getBachsConfig: () => ({ webhookSecret: "whsec_test" }) }));
vi.mock("@/lib/bachs/client", () => ({
  verifyBachsSignature: () => state.signed,
  toBachsCharge: vi.fn(),
  verifyBachsByReference: vi.fn(async () => ({ status: "not_found" })),
  acceptConvertedBachsCharge: vi.fn(),
}));
vi.mock("@/lib/bachs/virtual-account-server", () => ({
  handleVirtualAccountDeposit: vi.fn(async (eventId: string | null, dep: unknown) => {
    state.handled.push({ eventId, dep });
    if (state.outcome === "throw") throw new Error("db down");
    return state.outcome;
  }),
}));
vi.mock("@/lib/payments/events", () => ({
  claimProviderEventStrict: vi.fn(async () => state.claim),
  markProviderEvent: vi.fn(async (_p: string, _k: string, outcome: string) => void state.marked.push(outcome)),
}));
vi.mock("@/lib/ads-platform/payment-server", () => ({ handleFlutterwaveAdCharge: vi.fn() }));
vi.mock("@/lib/ai/credits/plan-webhook", () => ({ settleAttemptFromWebhook: vi.fn() }));
vi.mock("@/lib/ai/wallet/flutterwave-settle", () => ({ settleFlutterwaveTopup: vi.fn() }));
vi.mock("@/lib/coin/deposits", () => ({ settleCoinDeposit: vi.fn() }));
vi.mock("@/lib/landing/settings", () => ({ getLandingSettings: vi.fn() }));
vi.mock("@/lib/social/paid-verification", () => ({ confirmVerificationPayment: vi.fn() }));
vi.mock("@/lib/sub/server", () => ({ confirmSubPayment: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

const { POST } = await import("./route");

const deposit = (over: Record<string, unknown> = {}) => ({
  id: "evt_3ab4",
  type: "collection.succeeded",
  data: {
    charge_id: "ch_1a2b",
    checkout_id: null,
    reference: null,
    status: "SUCCEEDED",
    amount: "250000.00",
    currency: "NGN",
    settlement_amount: "249700.00",
    settlement_currency: "NGN",
    processing_fee: "300.00",
    payment_method_details: { type: "bank_transfer", bank_transfer: { sender_account_number: "2294879124", sender_bank_code: "058", narration: "1234567890", virtual_account: { account_number: "9902847361", type: "permanent" } } },
    ...over,
  },
});
const send = (body: unknown) => POST(new Request("http://t/api/bachs/webhook", { method: "POST", body: JSON.stringify(body), headers: { "x-bachs-signature-v2": "t=1,v1=00" } }));

beforeEach(() => {
  state.signed = true;
  state.claim = "new";
  state.outcome = "credited";
  state.handled = [];
  state.marked = [];
});

describe("Bachs webhook — virtual account deposits", () => {
  it("hands a signed deposit to the handler once and marks the event", async () => {
    const res = await send(deposit());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ outcome: "credited" });
    expect(state.handled).toHaveLength(1);
    expect(state.handled[0]).toMatchObject({ eventId: "evt_3ab4", dep: { chargeId: "ch_1a2b", amountMinor: 25_000_000, settlementMinor: 24_970_000, senderAccount: "2294879124" } });
    expect(state.marked).toEqual(["bank_transfer:credited"]);
  });

  it("acknowledges a duplicate without handling it again", async () => {
    state.claim = "done";
    expect((await send(deposit())).status).toBe(200);
    expect(state.handled).toHaveLength(0);
  });

  it("asks Bachs to retry when the event log or the handler fails", async () => {
    state.claim = "unavailable";
    expect((await send(deposit())).status).toBe(500);
    state.claim = "new";
    state.outcome = "throw";
    expect((await send(deposit())).status).toBe(500);
    state.outcome = "error";
    expect((await send(deposit())).status).toBe(500);
    expect(state.marked).toEqual([]);
  });

  it("never treats a checkout payment as a deposit", async () => {
    await send(deposit({ checkout_id: "chk_1", reference: "not-ours" }));
    expect(state.handled).toHaveLength(0);
  });

  it("reads nothing without a valid signature", async () => {
    state.signed = false;
    expect((await send(deposit())).status).toBe(401);
    expect(state.handled).toHaveLength(0);
  });
});
