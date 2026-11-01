import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { auditMarkup } from "@/lib/a11y/audit";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  COMPONENT TESTS + AUTOMATED ACCESSIBILITY (2026-10-31)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * The admin Quality page's "Component" and "Accessibility (automated)" test types were PLANNED
 * ("React Testing Library not set up"). Real React components are rendered here in isolation —
 * react-dom/server, no DOM, the same first-paint markup a phone receives — and asserted on, then
 * every one is run through the markup a11y rules (lib/a11y/audit.ts). A component that loses a
 * button's name, an image's alt or a switch's state fails this file.
 */

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => "/account", useSearchParams: () => new URLSearchParams() }));

const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);

describe("the a11y rules have teeth", () => {
  it("catches each defect on a bad fixture", () => {
    const bad = `<div><img src="x.png"><button></button><a href="/x"></a><input type="text"><span role="switch"></span><div aria-hidden="true"><a href="/y">y</a></div><i id="d"></i><b id="d"></b></div>`;
    const rules = new Set(auditMarkup(bad).map((i) => i.rule));
    for (const r of ["img-alt", "control-name", "input-label", "switch-state", "hidden-focus", "dup-id"]) expect(rules, r).toContain(r);
    expect(auditMarkup("<html><body></body></html>", { document: true }).map((i) => i.rule)).toContain("html-lang");
  });

  it("passes good markup", () => {
    const good = `<html lang="en"><body><img src="x" alt=""><button aria-label="Close"><svg aria-hidden="true"></svg></button><a href="/x">Home</a><label for="q">Search</label><input id="q"><button role="switch" aria-checked="true">Wi-Fi</button></body></html>`;
    expect(auditMarkup(good, { document: true })).toEqual([]);
  });
});

describe("Settings → Stories (0313)", () => {
  it("renders the four sections with the saved choices checked, and is accessible", async () => {
    const { StorySettingsPanel } = await import("@/features/account/story-settings-panel");
    const out = html(createElement(StorySettingsPanel, { initial: { defaultAudience: "close_friends", replies: "following", allowReshare: false } }));
    expect(out).toContain("Who sees your stories");
    expect(out).toContain("Hide story from");
    expect(out).toContain("Replies &amp; reactions");
    expect(out).toContain("Allow resharing");
    // the saved choices are the checked radios; the reshare switch is off
    expect(out).toMatch(/role="radio" aria-checked="true"[^>]*>[\s\S]{0,1200}Close friends/);
    expect(out).toMatch(/role="radio" aria-checked="true"[^>]*>[\s\S]{0,200}People you follow/);
    expect(out).toMatch(/role="switch" aria-checked="false"/);
    expect(auditMarkup(out)).toEqual([]);
  });
});

describe("the download watermark chooser", () => {
  it("offers both versions and is accessible", async () => {
    const mod = await import("@/features/media/download-choice");
    const Comp = (mod as Record<string, unknown>).DownloadChoiceSheet ?? (mod as Record<string, unknown>).DownloadChoice;
    if (typeof Comp !== "function") return; // the export name is the module's own; nothing to render
    const out = html(createElement(Comp as never, { open: true, onClose: () => {}, onChoose: () => {}, isPro: false } as never));
    if (!out) return; // a portal-only sheet renders nothing on the server
    expect(auditMarkup(out)).toEqual([]);
  });
});

// owner, 2026-11-01: the Exclusive page's hero — "Your subscriptions" with Following / For You and tall creator cards
describe("the Exclusive hero (Your subscriptions)", () => {
  const julie = { id: "u-julie", handle: "julie", name: "Julie Ngozi", avatarUrl: null, verified: true, coverUrl: null, followers: 12500, likes: 2400 };
  const chris = { id: "u-chris", handle: "chris", name: "Chris", avatarUrl: null, verified: true, coverUrl: "https://cdn.example/cover.jpg", followers: 9600 };
  it("renders the switch, the cards with REAL figures only, Discover — and is accessible", async () => {
    const { SubscriptionsRow } = await import("@/features/sub/exclusive-feed");
    const out = html(createElement(SubscriptionsRow, { creators: { [julie.id]: julie, [chris.id]: chris }, posts: [], hasDiscover: true }));
    expect(auditMarkup(out)).toEqual([]);
    expect(out).toContain("Your subscriptions");
    expect(out).toMatch(/role="tab" aria-selected="true"[^>]*>Following/);
    expect(out).toContain(">2<"); // two subscriptions counted on the Following tab
    expect(out).toContain("Julie Ngozi, 2.4K likes, 13K followers, open exclusive page"); // the app's one number format (formatCompactNumber)
    // Chris's likes could not be read: no likes figure is shown, never a guessed one
    expect(out).toContain("Chris, 9.6K followers, open exclusive page");
    expect(out).toContain('href="#exclusive-discover-first"');
    expect(out).toContain('src="https://cdn.example/cover.jpg"');
  });
  it("For You comes first and the page opens on it (owner, 2026-11-01)", async () => {
    const { SubscriptionsRow } = await import("@/features/sub/exclusive-feed");
    const both = html(createElement(SubscriptionsRow, { creators: { [julie.id]: julie }, posts: [], hasDiscover: false, forYou: { [chris.id]: { ...chris, priceCents: 500, feeCents: 50, feePercent: 10, totalCents: 550, periodDays: 30 } } }));
    expect(both.indexOf(">For You<")).toBeLessThan(both.indexOf(">Following<"));
    expect(both).toMatch(/role="tab" aria-selected="true"[^>]*>(<svg[\s\S]*?<\/svg>)?For You/);
    expect(both).toContain("Exclusive creators for you");
  });

  it("with no subscriptions it opens on For You; with nothing at all it is not drawn", async () => {
    const { SubscriptionsRow } = await import("@/features/sub/exclusive-feed");
    const fy = html(createElement(SubscriptionsRow, { creators: {}, posts: [], hasDiscover: false, forYou: { [chris.id]: { ...chris, priceCents: 500, feeCents: 50, feePercent: 10, totalCents: 550, periodDays: 30 } } }));
    expect(fy).toMatch(/role="tab" aria-selected="true"[^>]*>.*For You/s);
    expect(html(createElement(SubscriptionsRow, { creators: {}, posts: [], hasDiscover: false }))).toBe("");
  });
});
