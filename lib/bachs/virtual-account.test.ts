import { describe, expect, it } from "vitest";

import { decideDepositMatch, nairaToUsdCents, parseVirtualAccountDeposit, walletNumbersIn } from "./virtual-account";

// The deposit example from docs.bachs.io/guides/virtual-accounts/overview (read 2026-12-18), verbatim in shape.
const DOCS_DEPOSIT = {
  charge_id: "ch_1a2b3c4d5e6f",
  checkout_id: null,
  reference: null,
  status: "SUCCEEDED",
  amount: "250000.00",
  currency: "NGN",
  settlement_amount: "249700.00",
  settlement_currency: "NGN",
  processing_fee: "300.00",
  processing_fee_currency: "NGN",
  fee_bearer: "merchant",
  product_cart: null,
  customer: { id: null },
  payment_method_details: {
    type: "bank_transfer",
    bank_transfer: {
      sender_name: "JANE ADEYEMI",
      sender_bank: "Guaranty Trust Bank",
      sender_bank_code: "058",
      sender_account_number: "2294879124",
      session_id: "000013260922104115000821734502",
      narration: "INV-1042",
      virtual_account: { id: "va_8Hs2kQ4mZpXv", account_number: "9902847361", bank_name: "Nombank MFB", type: "permanent", expires_at: null },
    },
  },
  metadata: {},
};

describe("parseVirtualAccountDeposit", () => {
  it("reads the documented deposit exactly", () => {
    expect(parseVirtualAccountDeposit(DOCS_DEPOSIT)).toEqual({
      chargeId: "ch_1a2b3c4d5e6f",
      amountMinor: 25_000_000,
      currency: "NGN",
      settlementMinor: 24_970_000,
      feeMinor: 30_000,
      senderName: "JANE ADEYEMI",
      senderBank: "Guaranty Trust Bank",
      senderBankCode: "058",
      senderAccount: "2294879124",
      narration: "INV-1042",
      sessionId: "000013260922104115000821734502",
      vaAccountNumber: "9902847361",
    });
  });

  it("ignores a checkout payment, a non-permanent account, an unpaid status and an unreadable amount", () => {
    expect(parseVirtualAccountDeposit({ ...DOCS_DEPOSIT, checkout_id: "chk_1" })).toBeNull();
    const temp = structuredClone(DOCS_DEPOSIT);
    temp.payment_method_details.bank_transfer.virtual_account.type = "temporary";
    expect(parseVirtualAccountDeposit(temp)).toBeNull();
    expect(parseVirtualAccountDeposit({ ...DOCS_DEPOSIT, status: "pending" })).toBeNull();
    expect(parseVirtualAccountDeposit({ ...DOCS_DEPOSIT, amount: 2500.5 + 0.001 })).toBeNull();
    // the CLI's sample event is shaped like a checkout payment (docs): never a deposit
    expect(parseVirtualAccountDeposit({ checkout_id: "chk_x", status: "succeeded", amount: "10.00", currency: "NGN" })).toBeNull();
  });

  it("copes with every sender field being null, and refuses a settlement larger than the payment", () => {
    const bare = structuredClone(DOCS_DEPOSIT) as unknown as { payment_method_details: { bank_transfer: Record<string, unknown> } } & Record<string, unknown>;
    for (const k of ["sender_name", "sender_bank", "sender_bank_code", "sender_account_number", "narration", "session_id"]) bare.payment_method_details.bank_transfer[k] = null;
    const out = parseVirtualAccountDeposit(bare);
    expect(out?.senderAccount).toBeNull();
    expect(out?.narration).toBeNull();
    expect(parseVirtualAccountDeposit({ ...DOCS_DEPOSIT, settlement_amount: "300000.00" })?.settlementMinor).toBeNull();
  });
});

describe("walletNumbersIn", () => {
  it("finds ten-digit wallet numbers written with spaces or dashes", () => {
    expect(walletNumbersIn("FRENZ 1234567890")).toEqual(["1234567890"]);
    expect(walletNumbersIn("frenz 1234 567 890")).toEqual(["1234567890"]);
    expect(walletNumbersIn("1234-567-890 top up")).toEqual(["1234567890"]);
  });
  it("ignores numbers that aren't wallet numbers", () => {
    expect(walletNumbersIn("INV-1042")).toEqual([]);
    expect(walletNumbersIn("0123456789")).toEqual([]); // wallet numbers never start with 0
    expect(walletNumbersIn("12345678901")).toEqual([]); // eleven digits (a BVN or phone) is not one
    expect(walletNumbersIn(null)).toEqual([]);
  });
});

describe("decideDepositMatch", () => {
  it("credits a known sending account, or exactly one wallet number", () => {
    expect(decideDepositMatch({ knownSender: "u1", narrationUsers: [] })).toEqual({ kind: "match", userId: "u1", method: "known_sender" });
    expect(decideDepositMatch({ knownSender: "u1", narrationUsers: ["u1"] })).toEqual({ kind: "match", userId: "u1", method: "known_sender" });
    expect(decideDepositMatch({ knownSender: null, narrationUsers: ["u2"] })).toEqual({ kind: "match", userId: "u2", method: "narration" });
  });
  it("sends conflicts, several members and nobody to a person", () => {
    expect(decideDepositMatch({ knownSender: "u1", narrationUsers: ["u2"] }).kind).toBe("review");
    expect(decideDepositMatch({ knownSender: null, narrationUsers: ["u1", "u2"] }).kind).toBe("review");
    expect(decideDepositMatch({ knownSender: null, narrationUsers: [] }).kind).toBe("review");
  });
});

describe("nairaToUsdCents", () => {
  it("converts in integers and rounds down", () => {
    // ₦1,500 per $1 = 150,000 kobo per dollar. ₦249,700 → $166.46 (166.4666… rounded down)
    expect(nairaToUsdCents(24_970_000, 150_000)).toBe(16_646);
    expect(nairaToUsdCents(150_000, 150_000)).toBe(100);
  });
  it("refuses what can't be a whole cent or a real rate", () => {
    expect(nairaToUsdCents(1, 150_000)).toBeNull();
    expect(nairaToUsdCents(100, 0)).toBeNull();
    expect(nairaToUsdCents(1.5, 150_000)).toBeNull();
  });
});
