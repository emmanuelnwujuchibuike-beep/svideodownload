import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import type { Subscriber } from "@/lib/monetization/stats";

import { subscriberView } from "./subscriber-view";

const NOW = Date.parse("2026-12-19T12:00:00Z");
const base: Subscriber = {
  email: "a@b.c",
  plan: "pro",
  status: "active",
  provider: "manual",
  name: null,
  username: null,
  startedAt: "2026-12-15T10:45:46Z",
  periodEnd: "2027-01-15T10:45:46Z",
  cancelAtPeriodEnd: true,
  updatedAt: "2026-12-15T10:45:46Z",
  contract: null,
  renewals: 0,
  lastRenewalAt: null,
};

describe("the admin's subscriber details", () => {
  it("a month's grant: when it began, when it ends, and that it ends then", () => {
    const v = subscriberView(base, NOW);
    expect(v).toMatchObject({ started: "15 Dec 2026", ends: "15 Jan 2027", renewal: "Ends then", daysLeft: 27, warning: null });
  });

  it("a card subscription renews, and shows its price and renewals", () => {
    const v = subscriberView(
      { ...base, provider: "paystack", cancelAtPeriodEnd: false, periodEnd: "2026-12-29T13:21:15Z", contract: { amountMinor: 500000, currency: "NGN", interval: "monthly" }, renewals: 2, lastRenewalAt: "2026-11-29T13:21:15Z" },
      NOW,
    );
    expect(v.renewal).toBe("Renews on card");
    expect(v.warning).toBeNull();
    expect(v.price).toMatch(/5,000\.00 \/ monthly$/);
    expect(v.renewals).toBe("2 renewals, last 29 Nov 2026");
  });

  it("warns when a subscription that will not renew is about to end", () => {
    expect(subscriberView({ ...base, provider: "wallet", periodEnd: "2026-12-22T00:00:00Z" }, NOW).warning).toBe("Ends in 3 days");
    expect(subscriberView({ ...base, periodEnd: "2026-12-18T00:00:00Z" }, NOW).warning).toBe("Past its end date");
  });

  it("truth rule: a start never recorded says so, and an open-ended grant has no end date", () => {
    const v = subscriberView({ ...base, startedAt: null, periodEnd: null, cancelAtPeriodEnd: false }, NOW);
    expect(v.started).toBe("Not recorded");
    expect(v.ends).toBe("No end date");
    expect(v.daysLeft).toBeNull();
    // teeth: the last-change date must not leak into "Subscribed"
    expect(v.started).not.toBe(v.lastChange);
  });

  it("the list reads the start date the migration records, and the panel shows the details", () => {
    const stats = readFileSync(resolve(__dirname, "../../lib/monetization/stats.ts"), "utf8");
    expect(stats).toMatch(/started_at, current_period_end, cancel_at_period_end/);
    expect(readFileSync(resolve(__dirname, "../../supabase/migrations/0364_subscription_started_at.sql"), "utf8")).toMatch(/create trigger trg_subscriptions_started_at/);
    const panel = readFileSync(resolve(__dirname, "plan-manager.tsx"), "utf8");
    expect(panel).toMatch(/subscriberView\(s\)/);
    expect(panel).toMatch(/Subscribed<\/dt>/);
    expect(panel).toMatch(/Expires<\/dt>/);
  });
});
