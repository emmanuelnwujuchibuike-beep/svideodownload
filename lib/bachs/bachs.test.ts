import { createHmac } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Bachs, the Africa rail (owner 2026-12-11: naira in Nigeria, dollars elsewhere in Africa; Korapay keeps payouts).
 * The pure parts: money both ways, the webhook signature, what a session / event means, and what a checkout charges.
 */

vi.mock("server-only", () => ({}));
vi.mock("@/lib/landing/settings", () => ({ getLandingSettings: async () => ({ frenzAiCharacterReplace: { recharge: { checkoutCurrency: "USD", fxMarkupPercent: 0 }, localMinorUnitsPerUsd: 0 } }) }));
let rate: unknown = { minorPerUsd: 160_000 };
let market: number | null = 1_386;
vi.mock("@/lib/ai/character-replace/fx-rate-server", () => ({
  resolveCheckoutRate: async () => rate,
  marketRate: async () => (market === null ? null : { rate: { perUsd: market, provider: "test", fetchedAt: new Date().toISOString(), asOf: null }, source: "live" }),
}));
// Admin → Pricing → USD card (Bachs); default off in production, on here unless a test turns it off
let cardSwitch = true;
// the admin's card fee (owner 2026-12-14), 0 unless a test sets it
let cardFee = 0;
vi.mock("@/lib/bachs/card-usd-switch", () => ({ cardUsdSettings: async () => ({ on: cardSwitch, feeCents: cardFee }) }));
let stored: { reference: string; checkout_id: string }[] = [];
let attempts: Record<string, unknown>[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      upsert: async (row: { reference: string; checkout_id: string }) => (stored.push(row), { error: null }),
      select: () => ({
        eq: (_c: string, ref: string) => ({
          maybeSingle: async () => ({ data: (table === "bachs_checkouts" ? stored : attempts).find((r) => r.reference === ref) ?? null, error: null }),
        }),
      }),
    }),
  }),
}));

const { getBachsBalances, bachsDecimal, bachsMinor, verifyBachsSignature, toBachsCharge, createBachsCheckout, verifyBachsByReference, bachsFailureIsDefinite, BachsHttpError, BachsLocalRefusal, acceptConvertedBachsCharge } = await import("./client");
const { resolveBachsConfig, bachsEnabled } = await import("./config");
const { bachsChargeFor } = await import("./charge");
const { newBachsReference, bachsReferencePurpose, hostedReference, BACHS_REFERENCE_PREFIX } = await import("@/lib/payments/references");

const cfg = resolveBachsConfig({ BACHS_SECRET_KEY: "sk_sandbox_0123456789abcdef", BACHS_WEBHOOK_SECRET: "whsec_0123456789" });

beforeEach(() => {
  stored = [];
  attempts = [];
  market = 1_386;
  rate = { minorPerUsd: 160_000 };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("config", () => {
  it("needs BOTH the key and the webhook secret; the key's prefix picks the host", () => {
    expect(bachsEnabled(cfg)).toBe(true);
    expect(cfg.apiBase).toBe("https://sandbox-api.bachs.io");
    expect(resolveBachsConfig({ BACHS_SECRET_KEY: "sk_live_0123456789abcdef", BACHS_WEBHOOK_SECRET: "x" }).apiBase).toBe("https://api.bachs.io");
    expect(bachsEnabled(resolveBachsConfig({ BACHS_SECRET_KEY: "sk_sandbox_0123456789abcdef" }))).toBe(false);
    expect(bachsEnabled(resolveBachsConfig({}))).toBe(false);
  });
});

describe("money, exactly both ways", () => {
  it("minor units → a two-place decimal string, and back", () => {
    expect(bachsDecimal(193_822)).toBe("1938.22");
    expect(bachsDecimal(140)).toBe("1.40");
    expect(bachsMinor("1938.22")).toBe(193_822);
    expect(bachsMinor("75000.00")).toBe(7_500_000);
    expect(bachsMinor(10)).toBe(1_000);
  });
  it("teeth: anything inexact is refused or unreadable", () => {
    expect(() => bachsDecimal(1.5)).toThrow();
    expect(() => bachsDecimal(0)).toThrow();
    for (const v of ["1.234", "abc", "", null, -1]) expect(bachsMinor(v), String(v)).toBeNull();
  });
});

describe("references fit Bachs and say which rail and purpose they are", () => {
  it.each(Object.keys(BACHS_REFERENCE_PREFIX) as (keyof typeof BACHS_REFERENCE_PREFIX)[])("%s", (p) => {
    const r = newBachsReference(p);
    expect(r.length).toBeLessThanOrEqual(50);
    expect(bachsReferencePurpose(r)).toBe(p);
    expect(hostedReference(r)).toEqual({ rail: "bachs", purpose: p });
  });
  it("teeth: a 2026-10 Bachs reference (frenz_bachs_…) is NOT today's rail", () => {
    expect(bachsReferencePurpose("frenz_bachs_topup_1")).toBeNull();
    expect(hostedReference("frenz_bachs_topup_1")).toBeNull();
  });
});

describe("the webhook signature", () => {
  const body = JSON.stringify({ id: "evt_1", type: "collection.succeeded", data: { reference: "x" } });
  const now = 1_765_500_000_000;
  const sign = (secret: string, t = Math.floor(now / 1000), payload = body) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")}`;
  it("accepts our secret over the raw body, within 300 s", () => {
    expect(verifyBachsSignature(body, sign("whsec_0123456789"), "whsec_0123456789", now)).toBe(true);
    // a rotation sends two v1 values: either may match
    expect(verifyBachsSignature(body, `${sign("old_secret_xx")},v1=${sign("whsec_0123456789").split("v1=")[1]}`, "whsec_0123456789", now)).toBe(true);
  });
  it("teeth: another secret, an edited body, a replay or a missing header is refused", () => {
    expect(verifyBachsSignature(body, sign("attacker_secret"), "whsec_0123456789", now)).toBe(false);
    expect(verifyBachsSignature(body.replace("x", "y"), sign("whsec_0123456789"), "whsec_0123456789", now)).toBe(false);
    expect(verifyBachsSignature(body, sign("whsec_0123456789", Math.floor(now / 1000) - 301), "whsec_0123456789", now)).toBe(false);
    expect(verifyBachsSignature(body, null, "whsec_0123456789", now)).toBe(false);
    expect(verifyBachsSignature(body, "garbage", "whsec_0123456789", now)).toBe(false);
  });
});

describe("what a session or an event means", () => {
  it("🔴 a paid session says completed / succeeded, never SUCCEEDED in status (seen live 2026-10-09)", () => {
    expect(toBachsCharge({ status: "completed", reference: "r", pricing: { amount: "10.00", currency: "USD" } }, "r")).toMatchObject({ status: "success", amountMinor: 1000, currency: "USD", provider: "bachs" });
    expect(toBachsCharge({ status: "open", payment_status: "succeeded", charge: { amount: "1938.22", currency: "NGN", status: "succeeded" } }, "r")).toMatchObject({ status: "success", amountMinor: 193_822, currency: "NGN" });
    // the webhook's collection.succeeded data
    expect(toBachsCharge({ reference: "r", status: "SUCCEEDED", amount: "75000.00", currency: "NGN", customer: { email: "A@B.co" } }, null)).toMatchObject({ status: "success", amountMinor: 7_500_000, reference: "r", customerEmail: "a@b.co" });
  });
  it("teeth: open is pending, expired / cancelled is abandoned — never paid", () => {
    expect(toBachsCharge({ status: "open" }, "r").status).toBe("pending");
    expect(toBachsCharge({ status: "expired" }, "r").status).toBe("abandoned");
    expect(toBachsCharge({ status: "cancelled" }, "r").status).toBe("abandoned");
  });
});

describe("checkout and verify", () => {
  it("opens exactly the pinned DOLLAR charge (Bachs converts on its page), keeps the checkout id, and verifies by our reference", async () => {
    const calls: { url: string; body: Record<string, unknown>; headers: Record<string, string> }[] = [];
    const fetchMock = (async (url: string, init: { body?: string; headers: Record<string, string>; method: string }) => {
      if (init.method === "POST") {
        calls.push({ url, body: JSON.parse(init.body!), headers: init.headers });
        return new Response(JSON.stringify({ checkout_id: "chk_1", checkout_url: "https://checkout.bachs.io/c/abc", status: "open" }), { status: 201 });
      }
      // paid in naira on Bachs's page, but the session reports the price we set
      return new Response(JSON.stringify({ checkout_id: "chk_1", status: "completed", reference: "frenz_coin_dep_bx_" + "a".repeat(32), pricing: { currency: "USD", amount: "1.40" }, charge: { currency: "NGN", amount: "2240.00", status: "succeeded" } }), { status: 200 });
    }) as unknown as typeof fetch;
    const reference = "frenz_coin_dep_bx_" + "a".repeat(32);
    const out = await createBachsCheckout({ reference, charge: { currency: "USD", amountMinor: 140 }, email: "a@b.co", successUrl: "https://www.frenzsave.com/wallet?deposit=x", cancelUrl: "https://www.frenzsave.com/wallet?deposit=x", narration: "Frenz Coin deposit" }, { cfg, fetch: fetchMock });
    expect(out).toEqual({ url: "https://checkout.bachs.io/c/abc", checkoutId: "chk_1", paymentCurrency: "USD" });
    expect(calls[0]!.body).toMatchObject({ pricing: { currency: "USD", amount: "1.40" }, reference });
    // every method Bachs offers the member in their country — we never narrow it
    expect(calls[0]!.body).not.toHaveProperty("payment_method_types");
    expect(calls[0]!.headers["Idempotency-Key"]).toBe(reference);
    expect(stored).toEqual([{ reference, checkout_id: "chk_1" }]);
    expect(await verifyBachsByReference(reference, { cfg, fetch: fetchMock })).toMatchObject({ status: "success", amountMinor: 140, currency: "USD", reference });
  });
  it("teeth: no stored id = not found (never a guess); a 4xx is a definite refusal, a 5xx / 409 / timeout is not", async () => {
    expect((await verifyBachsByReference("frenz_coin_dep_bx_" + "b".repeat(32), { cfg })).status).toBe("not_found");
    expect(bachsFailureIsDefinite(new BachsHttpError("bad", 400))).toBe(true);
    expect(bachsFailureIsDefinite(new BachsLocalRefusal("x"))).toBe(true);
    for (const e of [new BachsHttpError("x", 500), new BachsHttpError("x", 409), new BachsHttpError("x", 429), new Error("timeout")]) expect(bachsFailureIsDefinite(e)).toBe(false);
  });
});

describe("what a checkout charges (owner 2026-12-12: naira for Nigeria into the naira balance, dollars elsewhere)", () => {
  it("Nigeria: a NAIRA checkout — the dollar price at the live rate, the rate pinned", async () => {
    expect(await bachsChargeFor(140, "NG")).toEqual({ ok: true, currency: "NGN", amountMinor: 224_000, fxMinorPerUsd: 160_000 });
  });
  it("the rest of Africa: the dollar price exactly — Bachs converts it on its page", async () => {
    for (const c of ["GH", "KE", "ZA", "SN", null]) expect(await bachsChargeFor(140, c), String(c)).toEqual({ ok: true, currency: "USD", amountMinor: 140, fxMinorPerUsd: null });
  });
  it("teeth: no naira rate = no Nigerian checkout (never a guessed rate); a bad price = no checkout", async () => {
    rate = { error: "rate-missing" };
    expect(await bachsChargeFor(140, "NG")).toEqual({ ok: false });
    for (const c of [0, -5, 1.5]) expect(await bachsChargeFor(c, "GH")).toEqual({ ok: false });
  });
});

describe("Pay by card in USD (owner 2026-12-13: Ghana's cedis mobile money failed — card and dollars too)", () => {
  it("the card choice is a card-only DOLLAR checkout outside Nigeria", async () => {
    for (const c of ["GH", "KE", "ZA", null]) expect(await bachsChargeFor(140, c, { cardUsd: true }), String(c)).toEqual({ ok: true, currency: "USD", amountMinor: 140, fxMinorPerUsd: null, methods: ["USD_CARD"] });
  });
  it("teeth: Nigeria never gets the USD card checkout — naira as always (owner 2026-12-14)", async () => {
    expect(await bachsChargeFor(140, "NG", { cardUsd: true })).toEqual({ ok: true, currency: "NGN", amountMinor: 224_000, fxMinorPerUsd: 160_000 });
    expect(await bachsChargeFor(0, "GH", { cardUsd: true })).toEqual({ ok: false });
  });
  it("the checkout asks Bachs for exactly those methods; without the choice it narrows nothing", async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetchMock = (async (_url: string, init: { body?: string }) => {
      bodies.push(JSON.parse(init.body!));
      return new Response(JSON.stringify({ checkout_id: "chk_2", checkout_url: "https://checkout.bachs.io/c/x" }), { status: 201 });
    }) as unknown as typeof fetch;
    const base = { email: "a@b.co", successUrl: "https://www.frenzsave.com/a", cancelUrl: "https://www.frenzsave.com/a", narration: "Frenz" };
    await createBachsCheckout({ ...base, reference: "frenz_site_bx_" + "c".repeat(32), charge: { currency: "USD", amountMinor: 140, methods: ["USD_CARD"] } }, { cfg, fetch: fetchMock });
    await createBachsCheckout({ ...base, reference: "frenz_site_bx_" + "d".repeat(32), charge: { currency: "USD", amountMinor: 140 } }, { cfg, fetch: fetchMock });
    expect(bodies[0]).toMatchObject({ pricing: { currency: "USD", amount: "1.40" }, payment_method_types: ["USD_CARD"] });
    expect(bodies[1]).not.toHaveProperty("payment_method_types");
  });
  it("teeth: switched off in the admin (Bachs has USD card under review) = never card-only, even when asked", async () => {
    cardSwitch = false;
    try {
      expect(await bachsChargeFor(140, "GH", { cardUsd: true })).toEqual({ ok: true, currency: "USD", amountMinor: 140, fxMinorPerUsd: null });
    } finally {
      cardSwitch = true;
    }
  });
  it("the admin's card fee is added to the USD card checkout only (owner 2026-12-14: Bachs takes $1 per USD withdrawal)", async () => {
    cardFee = 100;
    try {
      expect(await bachsChargeFor(1400, "GH", { cardUsd: true })).toEqual({ ok: true, currency: "USD", amountMinor: 1500, fxMinorPerUsd: null, methods: ["USD_CARD"] });
      // teeth: the main button and Nigeria's naira never carry it — the local-currency payment is not charged the same
      expect(await bachsChargeFor(1400, "GH", { cardUsd: false })).toEqual({ ok: true, currency: "USD", amountMinor: 1400, fxMinorPerUsd: null });
      expect(await bachsChargeFor(140, "NG", { cardUsd: true })).toEqual({ ok: true, currency: "NGN", amountMinor: 224_000, fxMinorPerUsd: 160_000 });
      // and a switched-off card button charges no fee either
      cardSwitch = false;
      expect(await bachsChargeFor(1400, "GH", { cardUsd: true })).toEqual({ ok: true, currency: "USD", amountMinor: 1400, fxMinorPerUsd: null });
    } finally {
      cardFee = 0;
      cardSwitch = true;
    }
  });
  it("teeth: no choice (outside a request, or the other button) = the member's own ways to pay, never card-only", async () => {
    expect(await bachsChargeFor(140, "GH")).not.toHaveProperty("methods");
    expect(await bachsChargeFor(140, "GH", { cardUsd: false })).not.toHaveProperty("methods");
  });
});

describe("a dollar checkout paid in naira (live incident 2026-12-13: a $1.40 Pro month paid as ₦2,146.37 was held)", () => {
  const REF = "frenz_site_bx_73e39757898a4c839b5d280d0ece8002";
  const paid = (amountMinor: number, currency = "NGN") => ({ provider: "bachs" as const, reference: REF, externalId: "chk_x", status: "success" as const, amountMinor, currency, channel: null, paidAt: null, reason: null });

  it("is taken as the exact dollar price when the naira covers it at the market rate", async () => {
    attempts = [{ reference: REF, provider_currency: "USD", provider_amount: 140 }];
    const out = await acceptConvertedBachsCharge(paid(214_637));
    expect(out.currency).toBe("USD");
    expect(out.amountMinor).toBe(140);
    expect(out.reason).toContain("NGN 214637");
  });

  it("teeth: too little naira, a naira checkout, no rate, or no attempt row leaves it exactly as Bachs said", async () => {
    attempts = [{ reference: REF, provider_currency: "USD", provider_amount: 140 }];
    // 140 × 1,386 × 0.95 = 184,338 kobo is the floor
    expect((await acceptConvertedBachsCharge(paid(184_000))).currency).toBe("NGN");
    market = null;
    expect((await acceptConvertedBachsCharge(paid(214_637))).currency).toBe("NGN");
    market = 1_386;
    attempts = [{ reference: REF, provider_currency: "NGN", provider_amount: 194_166 }];
    expect((await acceptConvertedBachsCharge(paid(214_637))).currency).toBe("NGN");
    attempts = [];
    expect((await acceptConvertedBachsCharge(paid(214_637))).currency).toBe("NGN");
    // a USD payment is never touched
    attempts = [{ reference: REF, provider_currency: "USD", provider_amount: 140 }];
    expect(await acceptConvertedBachsCharge(paid(140, "USD"))).toEqual(paid(140, "USD"));
  });
});

describe("the same for a creator subscription and paid verification (their price is charged_currency / charged_minor)", () => {
  it("reads the purchase's own table by the reference's purpose", async () => {
    const SUB = "frenz_sub_bx_" + "a".repeat(32);
    expect(bachsReferencePurpose(SUB)).toBe("sub_purchase");
    attempts = [{ reference: SUB, charged_currency: "USD", charged_minor: 500 }];
    const out = await acceptConvertedBachsCharge({ provider: "bachs", reference: SUB, externalId: "chk_y", status: "success", amountMinor: 700_000, currency: "NGN", channel: null, paidAt: null, reason: null });
    expect(out.currency).toBe("USD");
    expect(out.amountMinor).toBe(500);
  });
});

describe("GET /v1/balances (the admin financial overview, 0351)", () => {
  const answer = (body: unknown) => (async (url: string) => {
    expect(url).toMatch(/\/v1\/balances$/);
    return new Response(JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;
  it("reads available, pending and reserve per currency exactly", async () => {
    const out = await getBachsBalances({ cfg, fetch: answer({ balances: [{ currency: "ngn", available_balance: "125000.50", pending_balance: "0.00", reserve_balance: "10.00" }, { currency: "USD", available_balance: "12.34", pending_balance: "5.00" }], pending_settlements_by_day: [{ date: "2026-12-16", amount: "5.00" }] }) });
    expect(out.balances).toEqual([
      { currency: "NGN", availableMinor: 12_500_050, pendingMinor: 0, reserveMinor: 1000 },
      { currency: "USD", availableMinor: 1234, pendingMinor: 500, reserveMinor: 0 },
    ]);
    expect(out.pendingSettlementsByDay).toEqual([{ date: "2026-12-16", amount: "5.00" }]);
  });
  it("teeth: an amount it cannot read exactly, or no list, is an error — never a zero", async () => {
    await expect(getBachsBalances({ cfg, fetch: answer({ balances: [{ currency: "USD", available_balance: "12.345", pending_balance: "0" }] }) })).rejects.toThrow(/exactly/);
    await expect(getBachsBalances({ cfg, fetch: answer({ data: [] }) })).rejects.toThrow(/without a list/);
  });
});
