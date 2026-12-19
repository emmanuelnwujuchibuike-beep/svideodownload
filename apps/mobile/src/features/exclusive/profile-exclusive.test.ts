/**
 * Exclusive on profiles in the app. Getting accepted by Apple comes first (owner, 2026-12-19): these fail if the
 * iPhone app ever offers Subscribe, shows a price or tells people where to buy.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { AppExclusive } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { relationChips, visitorTabs } from "@/features/profile/visitor-profile";

import { centsFromDollars, dollarsField, howExclusiveWorks, offerAction, priceProblem, priceSummary, subscribedLine, withFee } from "./profile-exclusive";

const priced: AppExclusive = { inquiry: false, sellable: true, quote: { priceCents: 500, feeCents: 50, totalCents: 550, feePercent: 10, periodDays: 30, options: [] }, owner: null };
const inquiry: AppExclusive = { inquiry: true, sellable: false, quote: null, owner: null };
const src = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("what the Exclusive card offers", () => {
  it("Android: Subscribe with the price and fee", () => {
    expect(offerAction(priced, { state: "none" }, "android")).toBe("subscribe");
    expect(priceSummary(priced, "android")).toBe("$5.50 / 30 days · includes the 10% purchase fee");
  });
  it("iPhone: never Subscribe and never a price, even if one arrived (App Review 3.1.1)", () => {
    expect(offerAction(priced, { state: "none" }, "ios")).toBe("none");
    expect(priceSummary(priced, "ios")).toBeNull();
  });
  it("Inquire on both phones (no money moves); subscribers see their access everywhere", () => {
    expect(offerAction(inquiry, undefined, "ios")).toBe("inquire");
    expect(offerAction(inquiry, undefined, "android")).toBe("inquire");
    expect(offerAction(priced, { state: "active", until: null }, "ios")).toBe("subscribed");
    expect(subscribedLine({ state: "active", until: "2027-01-12T00:00:00Z" }, new Date("2026-12-19"))).toBe("Subscribed until 12 Jan 2027");
    expect(offerAction(null, undefined, "android")).toBe("none");
  });
});

describe("the iPhone app never sells or points to buying", () => {
  it("the explainer says nothing about paying on iPhone", () => {
    const ios = JSON.stringify(howExclusiveWorks("ios", { purchaseFeePercent: 10 }).members);
    expect(ios).not.toMatch(/subscribe from|pay|wallet|price|frenzsave\.com|website/i);
    expect(JSON.stringify(howExclusiveWorks("android", { purchaseFeePercent: 10 }).members)).toMatch(/10% purchase fee/);
  });
  it("Subscribe is only rendered when offerAction says so (teeth: fails if a screen bypasses it)", () => {
    const tab = src("features/exclusive/ExclusiveTab.tsx");
    expect(tab).toMatch(/const action = offerAction\(ex, page\?\.membership, Platform\.OS\)/);
    expect(tab).toMatch(/\{action === "subscribe" \? <Button label="Subscribe"/);
    expect(tab.match(/<SubscribeSheet/g)?.length).toBe(1);
    expect(tab).toMatch(/\{action === "subscribe" \? \(\s*<SubscribeSheet/);
    const bad = `<Button label="Subscribe" onPress={() => setSubscribing(true)} />`;
    expect(/\{action === "subscribe" \? <Button label="Subscribe"/.test(bad)).toBe(false);
  });
  it("no sexual content: the explainer keeps the rule", () => {
    expect(JSON.stringify(howExclusiveWorks("android"))).toMatch(/Sexual or explicit content is not allowed/);
  });
});

describe("money without floating point", () => {
  it("dollars ↔ cents", () => {
    expect(centsFromDollars("5")).toBe(500);
    expect(centsFromDollars("5.5")).toBe(550);
    expect(centsFromDollars("$12.05")).toBe(1205);
    expect(centsFromDollars("0.1")).toBe(10);
    expect(centsFromDollars("5.555")).toBeNull();
    expect(centsFromDollars("abc")).toBeNull();
    expect(dollarsField(550)).toBe("5.50");
    expect(dollarsField(500)).toBe("5");
  });
  it("the fee rounds down like the server (subscriptionCharge)", () => {
    expect(withFee(999, 10)).toBe(1098);
    expect(withFee(500, 12.5)).toBe(562);
  });
  it("bounds", () => {
    const b = { minPriceCents: 100, maxPriceCents: 10000 };
    expect(priceProblem(50, b)).toMatch(/lowest/);
    expect(priceProblem(20000, b)).toMatch(/highest/);
    expect(priceProblem(500, b)).toBeNull();
    expect(priceProblem(null, b)).toMatch(/Enter a price/);
  });
});

describe("someone's profile, like the website", () => {
  it("tabs: Exclusive only for a live creator", () => {
    expect(visitorTabs({ exclusive: null }).map((t) => t.key)).toEqual(["posts", "reels"]);
    expect(visitorTabs({ exclusive: inquiry }).map((t) => t.key)).toEqual(["posts", "reels", "exclusive"]);
  });
  it("relationship chips are real signals only", () => {
    expect(relationChips({ friendship: "none", followsYou: true, isFollowing: false, mutualFriends: 2 })).toEqual(["Follows you", "2 mutual friends"]);
    expect(relationChips({ friendship: "friends", followsYou: true, isFollowing: true, mutualFriends: 0 })).toEqual(["Friends"]);
    expect(relationChips({ friendship: "none", followsYou: false, isFollowing: false, mutualFriends: 0 })).toEqual([]);
  });
  it("the visitor profile has Follow, Likes and the Exclusive tab", () => {
    const u = src("app/u/[handle].tsx");
    expect(u).toMatch(/getApi\(\)\.follow\(p\.id, next\)/);
    expect(u).toMatch(/label="Likes"/);
    expect(u).toMatch(/<ExclusiveTab /);
    expect(src("app/(tabs)/profile.tsx")).toMatch(/<OwnerExclusive /);
  });
});
