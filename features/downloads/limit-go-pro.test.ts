import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// Owner, 2026-11-29 (screenshot of "Save failed · Daily limit reached"): clear and bold with a matching icon, no
// "Report this", and a Go Pro button with the price, the crossed-out original and the countdown, straight to Pro.
const card = readFileSync("features/downloads/floating-progress.tsx", "utf8");
const pro = readFileSync("features/downloads/limit-go-pro.tsx", "utf8");

describe("the daily-limit download card", () => {
  it("is recognised from the server's own sentence, with its own bold headline and an hourglass", () => {
    // owner 12-01: the daily AND the weekly sentence; the weekly one is headlined as the week
    expect(card).toContain('const limitHit = task?.status === "failed" && /^(Daily|Weekly) (download )?limit reached/.test(task.error ?? "");');
    expect(card).toContain('? "Weekly limit for free accounts reached on this device"');
    expect(card).toContain(': "Daily limit reached on this device"');
    expect(card).toContain('<Hourglass className="h-5 w-5" strokeWidth={2.5} />');
  });

  it("🔴 no Report button on it — Go Pro instead; other failures keep Report", () => {
    // the inline actions row shows nothing of its own for the limit (no Retry + Report pair)…
    expect(card).toContain(') : limitHit ? null : task.status === "failed" ? (');
    // …the limit's actions are their own full-width block under the icon and text: Go Pro, then Retry, no Report
    const start = card.indexOf('<div className="relative mt-3 flex flex-col items-stretch gap-2">');
    expect(start).toBeGreaterThan(0);
    const branch = card.slice(start, card.indexOf("</div>", start));
    expect(branch).toContain("<LimitGoPro />");
    expect(branch).toContain("Retry");
    expect(branch).not.toContain("ReportFailureButton");
    // teeth: the ordinary failure still has it
    expect(card).toContain("<ReportFailureButton");
  });

  it("Go Pro is the checkout button with the offer's price, the crossed-out original and the countdown, loaded lazily", () => {
    expect(pro).toMatch(/<UpgradeButton\s+plan="pro"/);
    expect(pro).toContain("{offer.price}");
    expect(pro).toMatch(/<s className="[^"]*">\s*\{offer\.originalPrice\}\s*<\/s>/);
    expect(pro).toContain("formatCountdown(clock)");
    expect(card).toContain('const LimitGoPro = dynamic(() => import("@/features/downloads/limit-go-pro")');
    expect(card).not.toMatch(/^import[^;]*limit-go-pro/m);
  });

  it("🔴 no gold — the brand's violet, a glowing purple crown (owner: \"there is nothing like gold in the brand color\")", () => {
    const banner = readFileSync("features/rewards/referral-banner.tsx", "utf8");
    const gold = /amber|yellow|gold(?!\w)|#f5c|#d4a/i;
    expect(pro.replace(/\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}/g, "")).not.toMatch(gold);
    const strip = banner.slice(banner.indexOf("function ProOfferStrip()"), banner.indexOf("function snoozeWeek()"));
    expect(strip).not.toMatch(gold);
    expect(pro).toContain("drop-shadow-[0_0_6px_hsl(var(--frenz-violet)/0.85)]");
    expect(strip).toContain("drop-shadow-[0_0_6px_hsl(var(--frenz-violet)/0.85)]");
    // the limit card's hourglass tile: the brand gradient
    expect(card).toContain('"bg-gradient-to-br from-frenz-blue to-frenz-violet text-white');
    // teeth
    expect('<Crown className="text-amber-300" />').toMatch(gold);
  });

  it("🔴 never together with the Earn credits modal: the limit closes it / stops it opening", () => {
    const manager = readFileSync("features/downloads/manager.ts", "utf8");
    // owner 12-01: the same branch takes the weekly limit too
    const limitBranch = manager.slice(manager.indexOf("} else if (/^(Daily|Weekly) (download )?limit reached/.test(reason)) {"));
    expect(limitBranch.slice(0, 600)).toContain("window.dispatchEvent(new Event(DOWNLOAD_LIMIT_EVENT));");
    const trigger = readFileSync("features/rewards/referral-banner-trigger.tsx", "utf8");
    expect(trigger).toContain("window.addEventListener(DOWNLOAD_LIMIT_EVENT, onLimit);");
    expect(trigger).toMatch(/const onLimit = \(\) => \{\s*cancel\(\);\s*setShowState\(false\);/);
  });
});

describe("🔴 the full-screen Upgrade to Pro sheet has no gold either (owner, 2026-11-29: \"Same here too\")", () => {
  it("brand violet only: the emblem, the label, the sale pill, the ticks and a glowing crown", () => {
    const sheet = readFileSync("features/monetization/upgrade-pro-sheet.tsx", "utf8").replace(/\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}/g, "");
    expect(sheet).not.toMatch(/amber|yellow|gold/i);
    expect(sheet).toContain("bg-gradient-to-br from-frenz-blue to-frenz-violet text-white");
    expect(sheet).toContain("bg-frenz-gradient-x");
    expect(sheet).toContain("drop-shadow-[0_0_6px_hsl(var(--frenz-violet)/0.85)]");
  });
});

describe("🔴 the price and the countdown are never on the same row (owner: \"slashing off $48.99\")", () => {
  it("row 1 holds the price and the crossed-out original; the countdown is its own row after it", () => {
    const pro = readFileSync("features/downloads/limit-go-pro.tsx", "utf8");
    const priceAt = pro.indexOf("{offer.originalPrice}</s>");
    const rowEnd = pro.indexOf("</span>\n        {clock !== null ? (");
    const clockAt = pro.indexOf("formatCountdown(clock)");
    expect(priceAt).toBeGreaterThan(0);
    expect(rowEnd).toBeGreaterThan(priceAt);
    expect(clockAt).toBeGreaterThan(rowEnd);
    expect(pro).toContain("flex w-full flex-col items-stretch");
  });
});
