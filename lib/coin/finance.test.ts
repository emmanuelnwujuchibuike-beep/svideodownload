import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

const { shapeCoinFinance } = await import("./finance");

const raw = {
  outstanding: { balance_cents: 1600, pending_cents: 0, held_cents: 50, apple_cents: 400, promo_cents: 100, withdrawable_cents: 1100, wallets: 3 },
  deposits: [
    { source: "apple_iap", count: 3, cents: 3000, last30_cents: 3000 },
    { source: "bachs", count: 2, cents: 500, last30_cents: 0 },
  ],
  spending: [
    { purpose: "ad_campaign", count: 1, cents: 100, apple_cents: 100, last30_cents: 100 },
    { purpose: "store", count: 2, cents: 350, apple_cents: 0, last30_cents: 350 },
    { purpose: "topup", count: 1, cents: 50, apple_cents: 0, last30_cents: 50 },
    { purpose: "ai_credits", count: 3, cents: 1500, apple_cents: 1000, last30_cents: 1500 },
  ],
  refunds_cents: 300,
  reversals_cents: 1050,
  apple_refunds: { count: 2, revoked_cents: 1050 },
  withdrawals_cents: 150,
  at: "2026-12-19T00:00:00Z",
};

describe("the admin's Frenz Coin finance", () => {
  it("puts every purpose under one of the owner's five categories, Ad Campaign apart from Marketplace", () => {
    const f = shapeCoinFinance(raw);
    expect(f.spending.map((s) => s.label)).toEqual(["AI Services", "Subscriptions", "Ad Campaign", "Marketplace", "Other Services"]);
    const by = Object.fromEntries(f.spending.map((s) => [s.category, s]));
    expect(by.ad_campaign).toMatchObject({ cents: 100, appleCents: 100 });
    expect(by.marketplace).toMatchObject({ cents: 400, count: 3 });
    expect(by.ai_services?.appleCents).toBe(1000);
    expect(f.spentCents).toBe(2000);
  });

  it("issued is the sum of every source, Apple named apart", () => {
    const f = shapeCoinFinance(raw);
    expect(f.issuedCents).toBe(3500);
    expect(f.deposits[0]).toMatchObject({ source: "apple_iap", label: "Apple in-app purchase" });
  });

  it("withdrawable is the database's number, never balance minus anything guessed here", () => {
    const f = shapeCoinFinance(raw);
    expect(f.outstanding).toMatchObject({ balanceCents: 1600, withdrawableCents: 1100, appleCents: 400, promoCents: 100 });
  });

  it("teeth: an empty answer is zeros, never a made-up figure", () => {
    const f = shapeCoinFinance({});
    expect(f.issuedCents + f.spentCents + f.outstanding.balanceCents).toBe(0);
    expect(f.spending).toHaveLength(5);
  });
});
