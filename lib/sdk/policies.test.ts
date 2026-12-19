import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { POLICIES, policyById, SUPPORT_EMAIL } from "./policies";

const root = process.cwd();
const read = (p: string) => readFileSync(resolve(root, p), "utf8");
const text = (id: string) => policyById(id)!.sections.flatMap((s) => [s.heading, ...s.body]).join("\n");

/** Words that sell or point somewhere to buy — never on a page the iPhone app shows as its own. */
const SELLING = /\$|₦|price|buy|purchase|subscribe|subscription|upgrade|\bpro\b|credits?\b|website|frenzsave\.com\/|android|web\b/i;

describe("Frenz policies", () => {
  it("every policy with a website path has a real page", () => {
    for (const p of POLICIES) if (p.webPath) expect(existsSync(resolve(root, "app/(marketing)", `.${p.webPath}`, "page.tsx")), p.webPath).toBe(true);
    expect(existsSync(resolve(root, "app/(marketing)/no-such-policy/page.tsx"))).toBe(false);
  });

  it("the native app has a screen for every policy", () => {
    expect(existsSync(resolve(root, "apps/mobile/src/app/policy/[id].tsx"))).toBe(true);
  });

  it("names the AI providers the routes really call", () => {
    const ai = text("ai-policy");
    expect(read("app/api/assistant/route.ts")).toContain("api.anthropic.com");
    expect(read("app/api/ai/media/route.ts")).toContain("api.anthropic.com");
    expect(ai).toMatch(/Anthropic \(Claude\)/);
    expect(existsSync(resolve(root, "lib/ai/kling"))).toBe(true);
    expect(ai).toMatch(/Kling AI/);
  });

  it("claims only controls that exist in code", () => {
    expect(text("ai-policy")).toMatch(/screens what you ask for/);
    expect(read("app/api/assistant/route.ts")).toMatch(/screenPrompt\(/);
    expect(read("app/api/ai/video/jobs/route.ts")).toMatch(/screenPrompt\(/);
    // owner 2026-12-19: free AI is the admin's and not always on — the page never promises it
    expect(text("iphone")).toMatch(/aren't always available/);
    expect(text("iphone")).not.toMatch(/is free|complimentary AI video|free daily allowance/);
    expect(read("apps/mobile/src/features/ai/FreeGift.tsx")).toMatch(/export function FreeGift/);
    expect(read("lib/ai/ios-rule.ts")).toMatch(/export function iphoneFreeOnly/);
    expect(text("community-guidelines")).toMatch(/zero tolerance for objectionable content or abusive users/);
    expect(text("community-guidelines")).toMatch(/Report/);
    expect(text("community-guidelines")).toMatch(/block/);
  });

  it("the iPhone page and the AI page sell nothing and point nowhere to buy", () => {
    expect(text("iphone").replace(/Nothing in Frenz AI is sold in the iPhone app: there are no AI prices, credits or plans in it\./g, "")).not.toMatch(SELLING);
    expect(text("ai-policy")).not.toMatch(SELLING);
    // teeth: a page that points elsewhere to buy fails
    expect("Get more on our website.").toMatch(SELLING);
    expect("Upgrade to Pro for more videos.").toMatch(SELLING);
  });

  it("gives a way to reach a person", () => {
    expect(SUPPORT_EMAIL).toMatch(/^[^@\s]+@frenzsave\.com$/);
    expect(text("community-guidelines")).toContain(SUPPORT_EMAIL);
  });
});
