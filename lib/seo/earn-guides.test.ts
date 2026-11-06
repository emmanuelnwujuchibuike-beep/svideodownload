import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { isAppOnlyPath } from "@/lib/auth/app-only-paths";
import { SUB_DEFAULTS } from "@/lib/rewards/config";

import { DEFAULT_EARN_FACTS, earnGuides, type EarnFacts } from "./earn-guides";
import type { Guide } from "./guides";

/** The earning guides state money and promise nothing: every amount follows the settings, and a feature that's off goes. */

const textOf = (g: Guide) => [g.title, g.description, g.h1, g.intro, ...g.blocks.flatMap((b) => [b.h2, ...(b.paragraphs ?? []), ...(b.steps ?? []), ...(b.bullets ?? [])]), ...g.faqs.flatMap((f) => [f.q, f.a]), g.cta.label].join("\n");
const allText = (f: EarnFacts) => earnGuides(f).map(textOf).join("\n");
const on: EarnFacts = { ...DEFAULT_EARN_FACTS, walletOn: true, giftSharePercent: 95, giftHoldHours: 1, giftConvertible: true, activities: [{ title: "Eligible downloads", body: "Earn 1 credit." }], followerMilestones: [{ followers: 100, credits: 5 }], cashOut: "Cash-outs are reviewed." };
const page = (f: EarnFacts, slug: string) => textOf(earnGuides(f).find((g) => g.path === `/earn/${slug}`)!);

describe("the searches the owner named each have a page", () => {
  it("every keyword family is in a title or heading", () => {
    const heads = earnGuides(on).map((g) => `${g.title} ${g.h1}`).join("\n");
    for (const k of [/monetise your content for free/i, /exclusive posts/i, /Nigerian banks/i, /activities and posts/i, /5 things to know to start earning for free/i, /fees and ways to withdraw/i]) expect(heads).toMatch(k);
  });

  it("no guide lands on a page a guest can't open, and each has its own text", () => {
    const gs = earnGuides(on);
    for (const g of gs) {
      expect(isAppOnlyPath(g.path), g.path).toBe(false);
      for (const r of g.related) expect(isAppOnlyPath(r), `${g.path} → ${r}`).toBe(false);
    }
    const sentences = gs.flatMap((g) => textOf(g).split(/(?<=[.!?])\s+|\n/).map((s) => [s, g.path] as const)).filter(([s]) => s.length > 60);
    const seen = new Map<string, Set<string>>();
    for (const [s, p] of sentences) seen.set(s, (seen.get(s) ?? new Set()).add(p));
    expect([...seen.entries()].filter(([, ps]) => ps.size > 1).map(([s]) => s)).toEqual([]);
  });
});

describe("amounts come from the settings", () => {
  it("the source file has no typed amount or fee", () => {
    const src = readFileSync("lib/seo/earn-guides.ts", "utf8");
    expect(src).not.toMatch(/[$₦]\d/);
    expect(src).not.toMatch(/\b\d+(\.\d+)?%/);
  });

  it("the default fees give the exact worked examples, flat fee included", () => {
    const t = page(on, "exclusive-post-fees-and-withdrawals");
    expect(t).toContain("your subscriber pays $11.00 and $10.00 goes into your balance");
    expect(t).toContain("the 10% fee is $10.00 and $90.00 is paid to you");
    expect(t).toContain("you need $100.20 available");
    expect(t).toContain("$0.20 below $300.00, $0.50 from $300.00 to $500.00, and $1.00 above $500.00");
  });

  it("a changed setting changes the copy (teeth)", () => {
    const f = { ...on, sub: { ...SUB_DEFAULTS, withdrawalFeePercent: 15, purchaseFeePercent: 5, minWithdrawalCents: 2500, flatFees: { ...SUB_DEFAULTS.flatFees, underCents: 40 } } };
    const t = page(f, "exclusive-post-fees-and-withdrawals");
    expect(t).toContain("$85.00 is paid to you");
    expect(t).toContain("you need $100.40 available");
    expect(t).not.toContain("$90.00");
    expect(page(f, "withdraw-to-nigerian-banks")).toContain("$25.00");
  });
});

describe("a switched-off feature leaves the copy", () => {
  it("gifts", () => {
    expect(page(on, "ways-to-earn")).toMatch(/Gifts: .*95%/);
    expect(page({ ...on, giftSharePercent: null }, "ways-to-earn")).not.toMatch(/Gifts:/);
  });

  it("the affiliate programme", () => {
    expect(page(on, "ways-to-earn")).toMatch(/affiliate programme: /);
    const off = { ...on, affiliate: { ...on.affiliate, enabled: false } };
    expect(page(off, "ways-to-earn")).not.toMatch(/affiliate/i);
    expect(page(off, "exclusive-affiliate-programme")).toMatch(/paused/);
  });

  it("credit activities, and paying from the wallet", () => {
    expect(page(on, "ways-to-earn")).toContain("Eligible downloads");
    expect(page({ ...on, activities: [], followerMilestones: [] }, "ways-to-earn")).not.toContain("Earn credits from your activities");
    expect(page(on, "earn-from-exclusive-posts")).toContain("Frenz Coin wallet");
    expect(page({ ...on, walletOn: false }, "earn-from-exclusive-posts")).not.toContain("Frenz Coin");
  });

  it("the watermark", () => {
    expect(page({ ...on, sub: { ...SUB_DEFAULTS, watermark: false } }, "protect-your-exclusive-content")).not.toMatch(/watermark shows/);
  });
});

describe("no promises", () => {
  const banned = /\bguarantee|\bmillions?\b|#1|testimonial|\bunlimited\b|passive income|get rich|\bearn \$|\d+ creators/i;

  it("no guarantee, invented figure or instant-money claim", () => {
    expect(allText(on)).not.toMatch(banned);
    // "instantly" appears only as the honest question, never as a promise
    for (const s of allText(on).split(/(?<=[.!?])\s+|\n/).filter((x) => /instantly/i.test(x))) expect(s).toBe("Can you earn instantly?");
    expect("Earn instantly from every post").not.toBe("Can you earn instantly?");
    expect("Reach millions of users").toMatch(banned);
  });

  it("the hold is stated wherever money timing is described, and follows the setting", () => {
    expect(page(on, "ways-to-earn")).toContain("24 working hours");
    expect(page({ ...on, sub: { ...SUB_DEFAULTS, holdWorkingHours: 48 } }, "withdraw-to-nigerian-banks")).toContain("48 working hours");
    expect(page({ ...on, sub: { ...SUB_DEFAULTS, holdWorkingHours: 0, holdDays: 0 } }, "ways-to-earn")).toContain("as soon as the payment is verified");
  });
});
