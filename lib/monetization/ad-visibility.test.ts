import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * "The hero section turns pure black when I click download, especially a
 * multiple download" (owner, 2026-08-09).
 *
 * ── The chain ────────────────────────────────────────────────────────────────
 * 1. `FullscreenInterstitial` renders `fixed inset-0 bg-black` — fully OPAQUE,
 *    covering the page — and reveals it when `shown === true`.
 * 2. `shown = open && hasAd === true`, and `hasAd` is whatever `AdSlot` passed
 *    to `onResolved`.
 * 3. `AdSlot` reported `Boolean(found)`: whether an ad ROW EXISTS.
 *
 * But `AdSlot` renders NOTHING for several rows that exist — a `pop` creative is
 * `display: contents` by design, a `video` row is played by a different
 * component, and any row missing its format's required fields falls through to
 * `return null`. Each of those made the slot answer "yes" and then paint
 * nothing: an opaque black screen over the whole page, with only the X to
 * escape.
 *
 * A BATCH is what surfaced it — the interstitial fires on every 3rd completed
 * download, and several completions in a row walk the counter onto a multiple
 * of three.
 *
 * ── Why a source test ────────────────────────────────────────────────────────
 * The failure is a DISAGREEMENT between two places in one file: what
 * `rendersVisibly` promises and what the render actually returns. Nothing type-
 * checks that relationship, and it produces no error — just a black rectangle.
 * These assertions keep the two in step.
 */
const SLOT = readFileSync(join(process.cwd(), "features/monetization/ad-slot.tsx"), "utf8");
const SHELL = readFileSync(
  join(process.cwd(), "features/monetization/fullscreen-interstitial.tsx"),
  "utf8",
);

describe("AdSlot reports visibility, not mere existence", () => {
  it("no longer answers with Boolean(found)", () => {
    // The exact expression that caused the black screen.
    expect(SLOT, "onResolved is back to reporting row existence").not.toMatch(
      /onResolved\?\.\(Boolean\(found\)\)/,
    );
  });

  it("answers through the visibility predicate", () => {
    expect(SLOT).toMatch(/onResolved\?\.\(rendersVisibly\(found\)\)/);
    expect(SLOT).toMatch(/function rendersVisibly/);
  });

  it("treats the two invisible formats as invisible", () => {
    /*
      `pop` paints no box (display: contents) and `video` is rendered by the
      placement that owns a player. Both are REAL ads — they must still run —
      but neither is something a wrapper can frame.
    */
    const fn = SLOT.slice(SLOT.indexOf("function rendersVisibly"));
    const body = fn.slice(0, fn.indexOf("\n}"));
    expect(body).toMatch(/case "pop":/);
    expect(body).toMatch(/case "video":/);
    // Both fall to the same `return false`.
    expect(body).toMatch(/case "pop":\s*\n\s*case "video":\s*\n\s*return false;/);
  });

  it("requires each visible format's own fields", () => {
    const fn = SLOT.slice(SLOT.indexOf("function rendersVisibly"));
    const body = fn.slice(0, fn.indexOf("\n}"));
    // A native ad with no link, or a display ad with no script, renders null.
    expect(body).toMatch(/case "native":\s*\n\s*return !!ad\.targetUrl;/);
    expect(body).toMatch(/case "display":\s*\n\s*return !!ad\.scriptCode;/);
  });

  it("an AdSense row shows nothing and says so at once (AdSense removed, owner 2026-11-28)", () => {
    expect(SLOT).toContain('if (ad.format === "adsense") return null;');
    expect(SLOT).toMatch(/case "adsense":\s*return false;/);
    expect(SLOT).not.toContain("AdSenseUnit");
    expect(SLOT).not.toContain('found?.format !== "adsense"');
  });

  it("keeps a case for every format the render branches on", () => {
    // Drift guard: a new format added to the render without a case here would
    // fall to `default: return false` and silently never show. That is the safe
    // direction, but it should be a deliberate choice, not an oversight.
    const rendered = [...SLOT.matchAll(/ad\.format === "(\w+)"/g)].map((m) => m[1]);
    const predicate = SLOT.slice(SLOT.indexOf("function rendersVisibly"));
    for (const format of new Set(rendered)) {
      expect(predicate, `rendersVisibly has no case for "${format}"`).toMatch(
        new RegExp(`case "${format}":`),
      );
    }
  });
});

describe("no consumer reveals an interstitial on the UNANSWERED state", () => {
  /*
    `hasAd` is THREE-state: null (not answered), false (no creative), true.

    `batch-ad-gate` used `shown={hasAd !== false}` — and `null !== false` is
    TRUE, so an OPAQUE full-screen black panel went up on the first frame of
    every batch, before the slot had reported anything. That is the "black
    flashing when a multiple download is selected" the owner reported, and it is
    batch-specific because this component only runs for a batch.

    Every other consumer already required a positive answer. This keeps them
    all honest: `!== false` is the bug, `=== true` is the contract.
  */
  const CONSUMERS = [
    "features/downloader/batch-ad-gate.tsx",
    "features/monetization/download-interstitial.tsx",
    "features/monetization/ad-surface.tsx",
    "features/monetization/download-complete-ad.tsx",
  ];

  it.each(CONSUMERS)("%s never treats null as 'has an ad'", (file) => {
    const src = readFileSync(join(process.cwd(), file), "utf8");
    expect(src, "`hasAd !== false` reveals the overlay before the slot answers").not.toMatch(
      /hasAd\s*!==\s*false/,
    );
  });

  it("the batch gate waits for a confirmed creative", () => {
    const src = readFileSync(join(process.cwd(), "features/downloader/batch-ad-gate.tsx"), "utf8");
    expect(src).toMatch(/shown=\{hasAd === true\}/);
  });

  it("no creative → the batch just runs, never a dead end (owner, 2026-08-16, superseding the same-day 'unavailable' spec)", () => {
    /*
      🔴 Reversed same day it shipped. The "Advertisement unavailable" dead
      end (no creative → block the batch, Try Again only) was a deliberate
      Part 16 choice — then the owner corrected it directly: "shouldnt stop
      download when there are no ad… when there are ad available user must
      watch complete before download will be granted." No ad inventory is not
      the visitor's problem to solve, so every "nothing to show" path now
      calls the SAME `bypass()` used for Pro/Business — `onProceed(null)`,
      no reward session pretended or required. The other half of that
      sentence is what MUST still hold: an ad that IS available can only be
      granted once it's run its full course, which is `shown={hasAd === true}`
      above plus `canSkip={remaining <= 0}` down in the render — never a
      skip-then-grant.
    */
    const src = readFileSync(join(process.cwd(), "features/downloader/batch-ad-gate.tsx"), "utf8");
    // The dead-end mechanism itself (state, setter, the "Try Again" UI) must
    // not come back — checked as actual identifiers, not prose, since the
    // surrounding comments legitimately reference the old behaviour by name.
    expect(src, "the dead-end mechanism must not come back").not.toMatch(
      /\bmarkUnavailable\b|setUnavailable\(true\)|if \(unavailable\)/,
    );
    expect(src).toMatch(/if \(hasAd === false\)/);
    expect(src).toMatch(/if \(phase === "gate"\) bypass\(\);/);
    // The ceiling for a slot that never answers at all must fail open too.
    expect(src).toMatch(/if \(phase === "gate" && hasAd === null\) bypass\(true\);/);
    // Full-duration watch requirement, unchanged: skip is only ever possible
    // once the countdown reaches zero, so "resolved" always means "watched".
    expect(src).toMatch(/canSkip=\{remaining <= 0\}/);
  });
});

describe("the interstitial only unveils itself for a real creative", () => {
  it("still paints a real ground, so a creative is never read as page content", () => {
    /*
      🔴 NO LONGER FULLY OPAQUE (owner, 2026-09-01: "it should show the main size
      and blur the background"). `bg-black` became `bg-black/80 backdrop-blur-md`
      so a rectangular creative — the Hilltop video slider is 300x250 — reads as
      an overlay instead of as a full-screen player that failed to paint.

      That is SAFE, and it is worth being explicit about why, because the header
      of this file describes an opaque sheet as part of an incident.

      Opacity was never the guard. What prevents the black screen is `AdSlot`
      reporting whether a row RENDERS VISIBLY rather than whether it exists, plus
      `shown = open && hasAd === true` — both still pinned, by the assertions
      above and below this one. Opacity only decided how BAD the failure looked
      when the guard was missing: fully opaque made it a dead black page, while a
      translucent, blurred ground leaves the page visible behind it. So this
      change makes the old failure mode less severe, not more.

      A ground is still asserted. Removing it altogether would put a creative
      straight onto the page with nothing separating the two, which is a
      different problem: an ad indistinguishable from content.
    */
    expect(SHELL).toMatch(/"fixed inset-0 bg-black\/80 backdrop-blur/);
  });

  it("stacks above whatever surface it is opened over", () => {
    /*
      The level is a PROP now, defaulting to the z-[60] this shell always had.

      It had to become one: z-[60] clears marketing-page chrome, which was all
      this needed while only the download / idle / exit triggers used it, but it
      is NOT enough over an app-surface viewer. The wallpaper viewer is
      `fixed inset-0 z-[100]`, so the reward gate rendered BEHIND it and the
      creative played its audio with nothing on screen.

      Both halves are pinned: the default, so the marketing call sites keep the
      level they were designed around, and the fact that it reaches the class
      list at all, so the prop cannot be quietly accepted and dropped.
    */
    expect(SHELL).toMatch(/z = "z-\[60\]"/);
    expect(SHELL).toMatch(
      /"fixed inset-0 bg-black\/80 backdrop-blur-md transition-opacity duration-200",\s*\n\s*z,/,
    );
  });

  it("gates every visible child on `shown`", () => {
    // Belt and braces: even if a slot lies, nothing paints until `shown`.
    expect(SHELL).toMatch(/shown \? "opacity-100" : "pointer-events-none opacity-0"/);
    expect(SHELL).toMatch(/!shown && "hidden"/);
  });

  it("still offers an escape while the countdown runs", () => {
    // A black screen with no way out is the worst version of this bug.
    expect(SHELL).toMatch(/Skip in \{remaining\}s/);
    expect(SHELL).toMatch(/aria-label="Close advertisement"/);
  });
});
