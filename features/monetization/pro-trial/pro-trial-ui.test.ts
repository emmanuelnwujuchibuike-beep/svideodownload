import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CRITICAL_PAGES, firstPaintFiles, serverRenderedSpecifiers } from "@/lib/perf/critical-css";
import { formatTrialMoney, PRO_TRIAL_FEE, PRO_TRIAL_FEE_SHOWN, trialEndDate, type ProTrialOffer, type ProTrialStatus } from "@/lib/trial/pro-trial";

import { cancelProTrial, startProTrial } from "./trial-adapter";
import { ProTrialCancelBody } from "./trial-cancel";
import { ProTrialButton, ProTrialRow } from "./trial-offer";
import { ProTrialSheetBody } from "./trial-sheet";
import { trialReturnResult } from "./trial-return-notice";
import { ProTrialStatusCard } from "./trial-status-card";

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const DAY = 86_400_000;
const NOW = Date.parse("2026-12-01T14:15:00Z");
// deliberately NOT a real Frenz price: the screens must show whatever the offer carries
const offer: ProTrialOffer = { planName: "Pro", durationDays: 5, fee: PRO_TRIAL_FEE, feeShown: PRO_TRIAL_FEE_SHOWN, subscription: { amountMinor: 123_400, currency: "NGN" }, interval: "monthly" };
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("🔴 the card-check sheet shows the offer's own values before any payment", () => {
  const html = text(renderToStaticMarkup(createElement(ProTrialSheetBody, { offer, now: NOW, state: "review", consent: false, onConsent: () => undefined, onConfirm: () => undefined })));
  it("the trial length, the price, the interval and the first charge date", () => {
    expect(html).toContain("Start your 5-day free trial");
    expect(html).toContain("₦1,234");
    expect(html).toContain("₦1,234/month");
    expect(html).toContain("Monthly");
    // the first charge date is the open time + the configured duration
    expect(html).toContain(new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(trialEndDate(NOW, 5)));
  });
  it("🔴 D3: the naira charged is in the label under the button and in the consent; the button says verify to claim", () => {
    expect(html).toContain("Verify card to claim free trial");
    expect(html).toContain("Card validity and fraud prevention fee applied: ₦200 (about $0.10), charged now");
    expect(html).toContain(`I agree to a one-time ${formatTrialMoney(PRO_TRIAL_FEE)} spam prevention fee now`);
    expect(html).toContain("which is not refundable");
    expect(html).not.toContain("Charged today");
  });
  it("owner 2026-12-01: the fee card and the card-payments-only note are removed from the sheet", () => {
    expect(html).not.toContain("Card Validity &amp; Fraud Prevention Fee");
    expect(html).not.toContain("Card Validity & Fraud Prevention Fee");
    expect(html).not.toContain("Card payments only.");
  });
  it("collects no card details and keeps the confirm button off until consent", () => {
    const raw = renderToStaticMarkup(createElement(ProTrialSheetBody, { offer, now: NOW, state: "review", consent: false, onConsent: () => undefined, onConfirm: () => undefined }));
    expect(raw).not.toMatch(/cc-number|card ?number"|autocomplete="cc-|name="(pan|cvv|cvc|expiry)"/i);
    expect(raw).toMatch(/<button[^>]*disabled=""[^>]*>[^]*Verify card/);
  });
});

describe("no emoji in any trial file (owner 2026-12-01: icons only)", () => {
  it("the trial button, sheet, cancel, status and notice sources carry no emoji", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = path.join(process.cwd(), "features/monetization/pro-trial");
    for (const f of fs.readdirSync(dir).filter((n: string) => /\.tsx?$/.test(n) && !n.includes(".test."))) {
      expect(fs.readFileSync(path.join(dir, f), "utf8"), f).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });
  it("the Everything Pro gives you card offers the trial beside Upgrade to Pro (owner 2026-12-01)", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync("features/monetization/tired-of-ads.tsx", "utf8");
    expect(src).toContain('import("@/features/monetization/pro-trial/trial-offer")');
    expect(src).toContain("{offer && Row ? <Row offer={offer}>{upgrade}</Row> : upgrade}");
    // a button may not sit inside a link: the card is a div, only Upgrade to Pro is the link
    expect(src).not.toMatch(/return \(\s*<Link/);
  });
});

describe("the small Start free trial button (owner 2026-11-30: beside Go Pro on every Pro and daily-limit card)", () => {
  it("says Start free trial with a gift ICON (never an emoji), and tells a screen reader the terms", () => {
    const raw = renderToStaticMarkup(createElement(ProTrialButton, { offer }));
    expect(text(raw)).toContain("Start free trial");
    expect(raw).toContain("lucide-gift");
    // owner 2026-12-01, the project's first rule: no emoji anywhere in the trial UI
    expect(raw).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(raw).toContain("aria-label=\"Start 5-day free trial. Verify your card to claim it. Then ₦1,234/month after 5 days. Cancel anytime before.\"");
    expect(raw).toMatch(/shrink-0/);
  });
  it("the upgrade button wraps its main button in the trial row, and only when there is an offer", () => {
    const s = src("features/monetization/upgrade-button.tsx");
    expect(s).toContain("(trialOffer && TrialRow ? <TrialRow offer={trialOffer}>{main}</TrialRow> : main)");
    // 🔴 card only (owner, 2026-11-30): beside the plain card checkout and Nigeria's card ("renews monthly") button — never
    // beside the bank transfer / USSD one-month button
    expect((s.match(/beside\(/g) ?? []).length).toBe(2);
    expect(s).toMatch(/beside\(\s*<button type="button" onClick=\{\(\) => go\(undefined, "renew"\)\}/);
    expect(s).not.toMatch(/beside\(\s*<button type="button" onClick=\{\(\) => go\(undefined, "once"\)\}/);
    expect(s).not.toMatch(/beside\(\s*<button type="button" onClick=\{\(\) => go\(undefined, "quarter"\)\}/);
    // Phase 3: the row's layout lives in the trial chunk, not on every page the upgrade button is on
    expect(s).not.toMatch(/min-w-0|flex gap-2|cloneElement/);
  });
  it("🔴 owner 12-01: the two buttons are IDENTICAL and STACKED full width — the trial copies the Pro button's look", () => {
    // a two-line Pro card (price over countdown) is the hard case: side by side it was squeezed off its edge
    const pro = "mt-2 flex flex-col w-full h-14 rounded-full bg-foreground text-background text-[17px] font-bold shadow-lg px-6";
    const raw = renderToStaticMarkup(ProTrialRow({ offer, children: createElement("button", { className: pro }, "Upgrade to Pro") }));
    const m = raw.match(/^<div class="grid gap-2 mt-2"><button class="([^"]+)">Upgrade to Pro<\/button><button[^>]*class="([^"]+)"[^>]*>.*Start free trial.*<\/button><\/div>$/);
    expect(m).not.toBeNull();
    const [, mainCls, trialCls] = m!;
    // same colour, height, radius, text size, weight, shadow, padding and full width: nothing makes one more noticeable
    for (const k of ["h-14", "rounded-full", "bg-foreground", "text-background", "text-[17px]", "font-bold", "shadow-lg", "px-6", "w-full"]) {
      expect(mainCls, k).toContain(k);
      expect(trialCls, k).toContain(k);
    }
    // the trial label is always ONE centred line, never icon-over-text
    expect(trialCls).toContain("flex-row");
    expect(trialCls).not.toContain("flex-col");
    expect(trialCls).toContain("whitespace-nowrap");
    expect(raw).toContain("lucide-gift");
  });
});

describe("🔴 the adapter never simulates a payment (Phase 4C: wired to OUR routes only)", () => {
  const realFetch = globalThis.fetch;
  const reply = (status: number, body: unknown) => (globalThis.fetch = (async () => new Response(JSON.stringify(body), { status })) as typeof fetch);
  it("redirects only to a Paystack https URL the SERVER returned", async () => {
    reply(200, { url: "https://checkout.paystack.com/abc" });
    expect(await startProTrial()).toEqual({ kind: "redirect", url: "https://checkout.paystack.com/abc" });
    reply(200, { url: "javascript:alert(1)" });
    expect((await startProTrial()).kind).toBe("failed");
  });
  it("a closed trial is 'unavailable'; an error is reported, never turned into success", async () => {
    reply(403, { reason: "not_available", error: "x" });
    expect(await startProTrial()).toEqual({ kind: "unavailable" });
    reply(503, { reason: "provider_unknown", error: "We couldn't confirm" });
    expect(await startProTrial()).toEqual({ kind: "failed", message: "We couldn't confirm" });
    reply(409, { error: "converting" });
    expect((await cancelProTrial()).kind).toBe("failed");
    globalThis.fetch = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    expect((await startProTrial()).kind).toBe("failed");
    globalThis.fetch = realFetch;
  });
  it("talks only to our own routes — never to Paystack from the browser, never with an amount or a user id", () => {
    const s = src("features/monetization/pro-trial/trial-adapter.ts");
    expect(s).not.toMatch(/paystack\.co|api\.paystack/);
    expect([...s.matchAll(/fetch\("([^"]+)"/g)].map((m) => m[1])).toEqual(["/api/trial/start", "/api/trial/cancel"]);
    expect(s).not.toMatch(/body:/);
  });
});

describe("the account card and the cancel confirmation", () => {
  const status = (state: ProTrialStatus["state"]): ProTrialStatus => ({ state, planName: "Pro", startedAt: new Date(NOW - DAY).toISOString(), endsAt: new Date(NOW + 2 * DAY).toISOString(), subscription: offer.subscription, interval: "monthly", nextChargeAt: state === "active" ? new Date(NOW + 2 * DAY).toISOString() : null });
  it("an active trial: the title, time left, the next charge amount and the interval", () => {
    const html = text(renderToStaticMarkup(createElement(ProTrialStatusCard, { trial: status("active"), now: NOW })));
    expect(html).toContain("Pro Trial Active");
    expect(html).toContain("2 days left");
    expect(html).toContain("₦1,234");
    expect(html).toContain("Not cancelled — renews automatically");
  });
  it("a cancelled trial keeps access to its end and charges nothing", () => {
    const html = text(renderToStaticMarkup(createElement(ProTrialStatusCard, { trial: status("cancelled"), now: NOW })));
    expect(html).toContain("You keep Pro until");
    expect(html).toContain("You won't be charged");
    expect(html).toContain("Cancelled — no charge will be made");
  });
  it("every state draws", () => {
    for (const s of ["expired", "converted", "payment_failed"] as const) expect(renderToStaticMarkup(createElement(ProTrialStatusCard, { trial: status(s), now: NOW })).length).toBeGreaterThan(100);
  });
  it("🔴 cancelling stops the charge, keeps access to the trial end, and the fee is not refunded", () => {
    const html = text(renderToStaticMarkup(createElement(ProTrialCancelBody, { trial: status("active"), state: "confirm", onConfirm: () => undefined, onKeep: () => undefined })));
    expect(html).toContain("subscription charge on");
    expect(html).toContain("won't happen");
    expect(html).toContain("You keep Pro until");
    expect(html).toContain("Nothing is removed today");
    expect(html).toContain("not refundable");
    expect(html).not.toContain(formatTrialMoney(PRO_TRIAL_FEE));
    expect(html).not.toMatch(/lose access (immediately|now)|access ends (now|today)/i);
  });
  it("reads only our own return values", () => {
    expect(trialReturnResult("success")).toBe("success");
    expect(trialReturnResult(["failed"])).toBe("failed");
    expect(trialReturnResult("paid")).toBeNull();
    expect(trialReturnResult(undefined)).toBeNull();
  });
});

describe("🔴 no Pro price is typed into the trial screens", () => {
  const PRICE = /(?:\$|US\$|₦|NGN\s?)\d/;
  const files = [
    ...readdirSync(join(process.cwd(), "features/monetization/pro-trial")).filter((f) => f.endsWith(".tsx") || f.endsWith(".ts")).filter((f) => !f.endsWith(".test.ts")).map((f) => `features/monetization/pro-trial/${f}`),
    "features/admin/pro-trial-settings.tsx",
    "lib/trial/pro-trial.ts",
    "lib/trial/pro-trial-source.ts",
  ];
  it.each(files)("%s", (f) => {
    // comments may name the fee; code may not hold any amount
    const code = src(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    expect(code).not.toMatch(PRICE);
  });
  it("teeth: a typed price is caught", () => {
    expect('<span>$4.99</span>').toMatch(PRICE);
    expect("₦200 card check").toMatch(PRICE);
  });
});

describe("🔴 the trial stays off every page's first paint (the landing budget)", () => {
  const TRIAL_UI = /[\\/]features[\\/]monetization[\\/]pro-trial[\\/]/;
  it.each(CRITICAL_PAGES.map((p) => [p.name, p.roots] as const))("%s inlines no trial file", (_name, roots) => {
    // the scanner that builds each fast page's inlined CSS: static imports and every dynamic() count as first paint
    expect(firstPaintFiles(process.cwd(), roots).filter((f) => TRIAL_UI.test(f))).toEqual([]);
  });
  it("the upgrade button reaches the trial only through a plain import() after the offer arrives", () => {
    const specs = serverRenderedSpecifiers(src("features/monetization/upgrade-button.tsx"));
    expect(specs.filter((s) => s.includes("pro-trial"))).toEqual([]);
    expect(src("features/monetization/upgrade-button.tsx")).toContain('import("@/features/monetization/pro-trial/trial-offer")');
  });
  it("teeth: a dynamic() or static import of the trial would be counted", () => {
    expect(serverRenderedSpecifiers('const X = dynamic(() => import("@/features/monetization/pro-trial/trial-offer"));')).toContain("@/features/monetization/pro-trial/trial-offer");
    expect(serverRenderedSpecifiers('import { ProTrialButton } from "@/features/monetization/pro-trial/trial-offer";')).toContain("@/features/monetization/pro-trial/trial-offer");
  });
});

describe("🔴 Phase 3: the Plan page carries only the trial code it can draw (measured)", () => {
  const staticImports = (code: string) => [...code.matchAll(/^import [^;]*?from\s*["']([^"']+)["']/gm)].map((m) => m[1]!);
  it("the status card (server), its cancel button and the return notice — never the offer button or the application page", () => {
    const trialImports = staticImports(src("app/(app)/account/plan/page.tsx")).filter((p) => p.includes("pro-trial"));
    expect(trialImports.sort()).toEqual(["@/features/monetization/pro-trial/trial-cancel", "@/features/monetization/pro-trial/trial-return-notice", "@/features/monetization/pro-trial/trial-status-card", "@/lib/trial/pro-trial-source"]);
  });
  it("the status card stays a server component (a client card was measured heavier)", () => {
    expect(src("features/monetization/pro-trial/trial-status-card.tsx")).not.toMatch(/^["']use client["']/m);
  });
  it("the return notice file pulls in no client module", () => {
    expect(staticImports(src("features/monetization/pro-trial/trial-return-notice.tsx")).filter((p) => /pro-trial|local-date/.test(p))).toEqual([]);
  });
});
