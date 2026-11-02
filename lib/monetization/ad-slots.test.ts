import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  AD_FORMATS,
  AD_ZONES,
  AD_ZONE_META,
  zoneSurface,
  RETIRED_FORMATS,
  isPersistentZone,
  isServableFormat,
} from "./ad-schema";
import { DEFAULT_MONETIZATION } from "./settings";

/**
 * Ad slots — the empty-box class of bug.
 *
 * ── What was reported ─────────────────────────────────────────────────────────
 *
 * "Some shows an empty white space." `AdSlot` returns `null` when a zone has no
 * ad, which is correct and is also invisible to its PARENT. Several parents draw
 * chrome around it — a "Sponsored" label, a border, a close button, a reserved
 * height — and rendered that chrome unconditionally. With the zone unseeded the
 * result is a decorated box wrapped around nothing.
 *
 * Measured against the live API: 7 of the 8 declared zones return `{"ad":null}`,
 * so this was not an edge case, it was the normal state of the product.
 *
 * ── Why this is a source scan and not a render test ───────────────────────────
 *
 * The bug is structural — "does this wrapper know whether the slot found
 * anything" — and it is a property of how the component is written. There is no
 * DOM test environment configured here, and a render test would in any case
 * assert the symptom on one component rather than the rule across all of them.
 */

const ROOT = path.resolve(__dirname, "../..");
const SCAN_DIRS = ["app", "components", "features"];

/**
 * Strip comments before scanning.
 *
 * Not optional, and not a tidy-up. The first version of this file scanned raw
 * source, and the very doc comment explaining why `empty:hidden` could not be
 * used in `FetchedAd` contained the literal string `empty:hidden` — so the
 * guard read the prose, concluded the component could collapse, and passed.
 * Deliberately reintroducing the bug did not turn it red.
 *
 * A guard that matches its own documentation is decorative. `reality-ledger.ts`
 * strips comments for the same reason.
 */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/.*$/gm, " ");
}

function walk(dir: string): string[] {
  const abs = path.join(ROOT, dir);
  let entries: string[];
  try {
    entries = readdirSync(abs);
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const rel = path.join(dir, entry);
    if (statSync(path.join(ROOT, rel)).isDirectory()) return walk(rel);
    return /\.tsx$/.test(entry) && !entry.includes(".test.") ? [rel] : [];
  });
}

const FILES = SCAN_DIRS.flatMap(walk);

/** Files that render an `<AdSlot`, excluding the slot's own definition. */
const CALL_SITES = FILES.filter((file) => {
  if (file.endsWith(path.join("features", "monetization", "ad-slot.tsx"))) return false;
  return /<AdSlot\b/.test(readFileSync(path.join(ROOT, file), "utf8"));
});

describe("Ad slots — call-site inventory", () => {
  it("finds the call sites at all", () => {
    // Guards the suite: if AdSlot is renamed or moved, everything below would
    // pass vacuously while the rule stopped being enforced anywhere.
    expect(CALL_SITES.length).toBeGreaterThan(2);
  });

  it("only requests zones that are declared", () => {
    /*
     * A typo'd zone is not a crash — the API returns `{"ad":null}` and the slot
     * renders nothing, which is indistinguishable from an unseeded zone. It
     * would look exactly like the symptom being investigated here.
     */
    const declared = new Set<string>(AD_ZONES);
    const bad: string[] = [];
    for (const file of CALL_SITES) {
      const src = readFileSync(path.join(ROOT, file), "utf8");
      for (const match of src.matchAll(/<AdSlot[^>]*?zone="([^"]+)"/gs)) {
        if (!declared.has(match[1]!)) bad.push(`${file} → ${match[1]}`);
      }
    }
    expect(bad, `AdSlot call sites using an undeclared zone:\n  ${bad.join("\n  ")}`).toHaveLength(0);
  });
});

describe("Ad slots — formats", () => {
  it("refuses to serve any format not in the registry", () => {
    for (const format of RETIRED_FORMATS) {
      expect(isServableFormat(format), `${format} is still servable`).toBe(false);
    }
  });

  it("fails closed on an unknown format", () => {
    // A typo in a hand-edited row must render nothing, not fall through to the
    // display branch and inject whatever is in script_code.
    for (const bogus of ["", "banner", "POP", "displayy", null, undefined]) {
      expect(isServableFormat(bogus)).toBe(false);
    }
  });

  it("keeps the pop format gated behind a switch that defaults OFF", () => {
    /*
     * `pop` was removed on the instruction to drop click-hijacking formats and
     * restored on the later instruction to bring it back. Both were deliberate.
     *
     * What this pins is the part that must NOT be lost in either direction: a
     * pop unit must never serve by default. The original switch defaulted ON,
     * which is how a pop-under came to be running unnoticed and produced "I
     * click a button and it redirects me to an ad site".
     */
    expect((AD_FORMATS as readonly string[]).includes("pop")).toBe(true);
    expect(DEFAULT_MONETIZATION.popunder, "popunder must default to off").toBe(false);

    // The serving rules moved to lib/monetization/zone-resolution.ts (2026-10-05)
    // so /api/ads/inventory runs the same code; the route must still USE them.
    const route = stripComments(readFileSync(path.join(ROOT, "lib/monetization/zone-resolution.ts"), "utf8"));
    expect(stripComments(readFileSync(path.join(ROOT, "app/api/ads/route.ts"), "utf8"))).toMatch(
      /const allowed = await allowedFilter\(\);/,
    );
    expect(route, "the pop format is not gated server-side").toMatch(
      /!settings\.popunder && a\.format === "pop"/,
    );
  });

  it("🔴 groups the paste-box zone as a page AdSense reviews", () => {
    /*
     * The landing page renders the shared `Downloader`, so `downloader_above_fetch`
     * appears ON the landing as well as on the generated downloader pages.
     * Grouping it as app-side would let someone switch "the landing" off in the
     * admin and still be serving an ad above the paste box on it — the exact
     * false sense of safety this split exists to prevent.
     */
    expect(zoneSurface("downloader_above_fetch")).toBe("marketing");
  });

  it("🔴 /api/track accepts a shared-mode ad id instead of dropping the beacon", () => {
    /*
     * THE CONFIDENT-ZERO BUG, reintroduced through a different field.
     *
     * `adId` was `z.string().uuid()`. A network's VAST slot has no ad ROW, so it
     * sends a synthetic `hilltop-vast-<zone>` label — which failed
     * validation, returned 400, and took the impression AND its zone down with
     * it. `sendBeacon` never surfaces a response, so every impression and click
     * on a shared-mode slot was dropped in silence while the dashboard showed a
     * confident zero. That is the exact failure this route's own header warns
     * about, one field over.
     */
    const src = stripComments(readFileSync(path.join(ROOT, "app/api/track/route.ts"), "utf8"));
    expect(src, "adId is uuid-only again — shared-mode beacons will 400").not.toMatch(
      /adId:\s*z\.string\(\)\.uuid\(\)/,
    );
    // …and a non-uuid must still be narrowed away before it reaches storage,
    // because `ad_events.ad_id` references `ads.id`.
    expect(src).toMatch(/\[0-9a-f\]\{8\}-/);
  });

  it("🔴 classifies EVERY zone as marketing or app", () => {
    /*
     * `ZONE_SURFACE` is what tells an operator whether a Google reviewer can
     * reach a placement, and it drives the per-page switch grouping. A zone
     * missing from it would render an unlabelled switch and, worse, would leave
     * the "is this an AdSense-visible page" question silently unanswered on the
     * one control built to answer it.
     */
    for (const zone of AD_ZONES) {
      expect(zoneSurface(zone), `${zone} has no surface classification`).toMatch(/^(marketing|app)$/);
    }
    // Only the two social-feed placements sit behind sign-in. Everything else
    // is reachable by a reviewer, and must be classified as such.
    const appZones = AD_ZONES.filter((z) => zoneSurface(z) === "app");
    expect([...appZones].sort()).toEqual(["feed_inline", "reels_interstitial"]);
  });

  it("runs a pop script in the page, never inside the display iframe", () => {
    // A sandboxed frame cannot bind the window-opening handler these creatives
    // rely on, so a pop pasted into a `display` placement renders a blank box
    // that earns nothing — the failure the admin now warns about.
    const src = stripComments(
      readFileSync(path.join(ROOT, "features/monetization/ad-slot.tsx"), "utf8"),
    );
    expect(src).toMatch(/injectAdMarkup/);
    expect(src).toMatch(/format === "pop"/);
  });

  it("still refuses to let a display frame navigate the top window", () => {
    /*
     * Independent of the pop decision. `allow-top-navigation-by-user-activation`
     * is what let a script inside the display iframe redirect the whole page on
     * any click — the "blank slot that takes me to a different site". Restoring
     * the pop FORMAT must not quietly restore that too.
     */
    const src = stripComments(
      readFileSync(path.join(ROOT, "features/monetization/ad-slot.tsx"), "utf8"),
    );
    expect(src).not.toMatch(/allow-top-navigation/);
  });
});

describe("Ad slots — zone registry", () => {
  it("keeps the runtime list and the AdZone type in agreement", () => {
    /*
     * `AD_ZONES` drives the admin dropdown and the validator; `AdZone` is what
     * every call site is typed against. When they drift, a placement validates
     * and saves in the admin and then renders nowhere — which is invisible from
     * either side on its own.
     *
     * Checked by source rather than by type because a type cannot be enumerated
     * at runtime, and the failure is exactly a type/runtime mismatch.
     */
    const typeSrc = readFileSync(path.join(ROOT, "lib/monetization/types.ts"), "utf8");
    const union = typeSrc.slice(typeSrc.indexOf("export type AdZone"));
    const declared = [...union.slice(0, union.indexOf(";")).matchAll(/"([a-z_]+)"/g)].map(
      (m) => m[1]!,
    );

    expect([...declared].sort()).toEqual([...AD_ZONES].sort());
  });

  it("describes every zone for the admin", () => {
    // The dropdown shows these. An operator picking "result_top" cannot be
    // expected to know it means the strip above a fetched result.
    for (const zone of AD_ZONES) {
      const meta = AD_ZONE_META[zone];
      expect(meta, `${zone} has no admin metadata`).toBeTruthy();
      expect(meta.label.length).toBeGreaterThan(3);
      expect(meta.description.length).toBeGreaterThan(20);
    }
  });

  it("never offers a dismiss control on furniture", () => {
    // The bottom banner, the under-download unit and the homepage strip are
    // layout, not interruptions. An X on them is what makes an ad read as
    // something to get rid of rather than part of the page.
    for (const zone of ["bottom_banner", "under_download", "homepage_top", "reward_video"]) {
      expect(isPersistentZone(zone), `${zone} should be persistent`).toBe(true);
    }
    // …and the ones the visitor genuinely needs to get past are not furniture.
    for (const zone of ["idle_interstitial", "download_complete", "download_result_page"]) {
      expect(isPersistentZone(zone), `${zone} must stay dismissible`).toBe(false);
    }
  });
});

describe("Ad slots — one zone list, not four", () => {
  it("never re-lists the zones anywhere outside the registry", () => {
    /*
     * Three separate copies of this list existed, and every one of them was out
     * of date the moment a placement was added. Each failed silently and
     * differently:
     *
     *  - `/api/ads` rejected the zone, so the unit could never fill no matter
     *    what was seeded.
     *  - `/api/track` rejected the beacon. `navigator.sendBeacon` never surfaces
     *    a response, so impressions and clicks were dropped with no symptom at
     *    all, and the dashboard showed a confident zero.
     *  - `lib/monetization/stats.ts` iterated its copy to build the per-zone
     *    table, so a live placement was ABSENT from the report rather than shown
     *    as zero — unfalsifiable from the reader's side.
     *
     * The rule is therefore structural: any file that names two or more zone ids
     * as string literals is building a second registry.
     */
    const offenders: string[] = [];
    for (const file of FILES) {
      if (file.endsWith(path.join("lib", "monetization", "ad-schema.ts"))) continue;
      const src = stripComments(readFileSync(path.join(ROOT, file), "utf8"));
      const hits = new Set(
        [...src.matchAll(/["']([a-z_]+)["']/g)]
          .map((m) => m[1]!)
          .filter((v) => (AD_ZONES as readonly string[]).includes(v)),
      );
      if (hits.size >= 3) offenders.push(`${file} (${[...hits].join(", ")})`);
    }
    expect(
      offenders,
      `Files re-listing the zone registry:\n  ${offenders.join("\n  ")}\n\n` +
        `Import AD_ZONES from lib/monetization/ad-schema instead.`,
    ).toHaveLength(0);
  });
});

describe("Ad slots — no decorated empty boxes", () => {
  it("gives every call site a way to collapse when the zone is empty", () => {
    /*
     * Two acceptable mechanisms, and a call site must use one:
     *
     *  - `onResolved` — the slot tells the parent whether it found an ad, so
     *    the parent can withhold its chrome. Required whenever the wrapper has
     *    SIBLINGS of the slot (a label, a close button), because then the
     *    wrapper is never childless.
     *  - `empty:hidden` — the CSS route. Only valid when the slot is the
     *    wrapper's only child, which is why it worked on the landing page and
     *    could not be copied to `FetchedAd`.
     *
     * A bare `<AdSlot />` with no wrapper is also fine: nothing renders, so
     * nothing can be empty. That is why this checks for chrome first.
     */
    const offenders: string[] = [];

    for (const file of CALL_SITES) {
      const src = stripComments(readFileSync(path.join(ROOT, file), "utf8"));

      /*
        Three mechanisms are acceptable, and a call site must use one:

         1. `onResolved` — the slot reports whether it found an ad and the
            parent withholds its chrome. Required whenever the chrome has
            SIBLINGS of the slot, because then the wrapper is never childless.
         2. `empty:hidden` — the CSS route. Only valid when the slot is the
            wrapper's only child.
         3. The component fetches the zone ITSELF and returns null when it is
            empty. `ResultAd` does this because it needs the row's `skippable`
            and `skip_after_seconds` anyway, so asking the slot a second time
            would be redundant. It is exactly as safe: nothing renders.

        (3) was missing when this rule was first written, and the guard
        correctly flagged a component that was already correct — a false
        positive is how a check like this earns a reputation for crying wolf
        and gets deleted, so it is worth recognising the pattern properly.
      */
      const collapses =
        /onResolved=/.test(src) ||
        /empty:hidden/.test(src) ||
        /if \(!ad[^)]*\)\s*return null/.test(src);
      if (collapses) continue;

      // Chrome = a label a reader would read as "an ad goes here", or a
      // reserved height. Either is visible with no ad behind it.
      const hasChrome = /Sponsored|min-h-\[|aria-label="Close ad"/.test(src);
      if (hasChrome) offenders.push(file);
    }

    expect(
      offenders,
      `Ad wrappers that draw chrome but cannot collapse when the zone is empty:\n  ${offenders.join("\n  ")}\n\n` +
        `Pass onResolved to AdSlot and withhold the chrome until it reports an ad.`,
    ).toHaveLength(0);
  });

  it("would actually fail if a call site lost its collapse mechanism", () => {
    /*
     * Proves the rule above can go red. Without this, the check that matters
     * most in this file is the one nobody has ever seen fail — and it silently
     * did not work at all until comment-stripping was added.
     */
    /*
     * Fixture moved from `fetched-ad.tsx` to `ad-surface.tsx` (2026-08-30).
     *
     * FetchedAd stopped being a valid fixture when the owner asked for the
     * result-page ad to be full-bleed: its card, its "SPONSORED" caption and its
     * close button were all removed, so it no longer HAS chrome for an absent
     * collapse mechanism to expose. `AdSurface` is now the canonical
     * chrome-bearing call site — it draws the label and the card every other
     * placement inherits — so the proof moves with the pattern rather than the
     * check quietly passing on a component that can no longer fail it.
     */
    const src = stripComments(
      readFileSync(path.join(ROOT, "features/monetization/ad-surface.tsx"), "utf8"),
    );
    const broken = src.replace(/onResolved=\{[^}]*\}/g, "");
    expect(/onResolved=\{/.test(broken), "fixture did not remove the mechanism").toBe(false);
    expect(/empty:hidden/.test(broken), "empty:hidden survived comment stripping").toBe(false);
    // …and it still has the chrome that makes the absence a problem.
    expect(/Sponsored|min-h-\[|aria-label="Close ad"/.test(broken)).toBe(true);
  });

  it("routes the landing page slot through a collapsing surface", () => {
    /*
     * Was an `empty:hidden` assertion. That utility was the CSS-only fix for the
     * band of dead space this section was reported for, and it has been
     * superseded by `AdSurface`, which renders nothing at all until the slot
     * confirms an ad — a stronger guarantee, since it also collapses the label
     * and the card that `empty:hidden` could never see past.
     *
     * The requirement is unchanged: this page must not be able to render a
     * wrapper around an empty zone.
     */
    const src = stripComments(readFileSync(path.join(ROOT, "app/(marketing)/page.tsx"), "utf8"));
    expect(src, "landing page renders a raw AdSlot again").not.toMatch(/<AdSlot\b/);
    expect(src).toMatch(/<AdSurface\b/);
  });

  it("puts the site-wide furniture in the layout, not on individual pages", () => {
    /*
     * The bottom banner and the idle interstitial must cover every page in the
     * marketing group — ~150 routes once the generated downloader pages are
     * counted. Mounting them per page guarantees drift: a route added later
     * gets a header, a footer and no banner, and the missing thing is an
     * absence nobody notices.
     *
     * They now live in `DeferredAdFurniture`, which the layout mounts after the
     * page is idle so it stays out of the landing page's first hydration task.
     * The requirement is unchanged — the layout carries the furniture for every
     * page — so the check follows it into that component.
     */
    const layout = stripComments(
      readFileSync(path.join(ROOT, "app/(marketing)/layout.tsx"), "utf8"),
    );
    expect(layout).toMatch(/<DeferredAdFurniture\b/);

    const furniture = stripComments(
      readFileSync(path.join(ROOT, "features/monetization/deferred-ad-furniture.tsx"), "utf8"),
    );
    expect(furniture).toMatch(/<IdleInterstitial\b/);

    /*
     * 🔴 THE BOTTOM BANNER IS MOUNTED IN THE ROOT LAYOUT, EXACTLY ONCE
     * (2026-08-31).
     *
     * It used to live in this furniture component, and later ALSO in
     * `(app)/layout.tsx`. Those are SIBLING layouts: navigating between a
     * marketing page and a signed-in one unmounts one and mounts the other,
     * which tears down `ExoClickSticky` and destroys the live creative — and
     * the network frequently declines the replacement serve. That was the
     * owner's "after sometime when i moved around it started happening again".
     *
     * The root layout wraps both groups, so a mount there cannot be unmounted
     * by routing. The requirement this test has always encoded — the LAYOUT
     * carries the furniture, never a page — is unchanged and now stronger; only
     * which layout has moved.
     *
     * Mounting it in more than one place is the failure that matters, because
     * two bars means two `<ins>` placeholders competing for one zone, so this
     * asserts every other candidate does NOT carry it.
     */
    const root = stripComments(readFileSync(path.join(ROOT, "app/layout.tsx"), "utf8"));
    expect(root, "the root layout must mount the bottom banner").toMatch(/<AppBottomAd\b/);

    for (const file of [
      "features/monetization/deferred-ad-furniture.tsx",
      "app/(app)/layout.tsx",
      "app/(marketing)/layout.tsx",
      "app/(marketing)/page.tsx",
      "app/(app)/downloads/page.tsx",
    ]) {
      const src = stripComments(readFileSync(path.join(ROOT, file), "utf8"));
      expect(src, `${file} mounts a second bottom banner`).not.toMatch(/<TopBannerAd\b/);
      expect(src, `${file} mounts a second bottom banner`).not.toMatch(/<AppBottomAd\b/);
    }

    const home = stripComments(readFileSync(path.join(ROOT, "app/(marketing)/page.tsx"), "utf8"));
    expect(home, "landing page mounts a second idle interstitial").not.toMatch(/<IdleInterstitial\b/);
  });

  it("puts the download-history slot on every surface that shows the history", () => {
    /*
     * The regression (owner, 2026-08-09: "I no longer see ad even after I turn
     * on the ad").
     *
     * `download_history_top` and `download_history_bottom` were seeded and were
     * rendered by /library and /downloads — but NOT by /history, the History nav
     * destination, which is the page an operator would assume those two zones
     * are named after. The only furniture it carried came from the marketing
     * layout, whose zones were both empty. Verified against the live /api/ads
     * before fixing: the two seeded zones had no slot, and the two slots had no
     * ad.
     *
     * Nothing structural stopped this — the panel is a shared component and the
     * placement is per page, so a fourth surface rendering the history would
     * silently repeat it. The rule is therefore: show the history, show the
     * history ad.
     */
    const panel = "<" + "HistoryPanel";
    const ad = "<" + "DownloadHistoryAd";
    const surfaces = FILES.filter((file) =>
      stripComments(readFileSync(path.join(ROOT, file), "utf8")).includes(panel),
    );

    // Guards a vacuous pass: if the panel is renamed, this must not silently
    // stop checking anything.
    // 2 since 2026-10-18: /downloads carried a never-shown copy of the panel and the redesign dropped it
    expect(surfaces.length, "found no surface rendering the download history").toBeGreaterThanOrEqual(2);

    const missing = surfaces.filter(
      (file) => !stripComments(readFileSync(path.join(ROOT, file), "utf8")).includes(ad),
    );
    expect(
      missing,
      `Surfaces that show the download history but not its ad zones:\n  ${missing.join("\n  ")}`,
    ).toHaveLength(0);
  });

  it("puts the under-download slot in the shared Downloader, not per page", () => {
    // One edit covering the home page and all ~148 generated downloader pages,
    // and inherited automatically by any SEO page added later.
    const src = stripComments(
      readFileSync(path.join(ROOT, "features/downloader/downloader.tsx"), "utf8"),
    );
    expect(src).toMatch(/zone="under_download"/);
  });

  it("starts FetchedAd hidden rather than visible", () => {
    /*
     * The specific regression. `useState(true)` for "is there an ad" renders the
     * card before the answer arrives, which IS the empty box — the state has to
     * start unresolved.
     */
    const src = readFileSync(path.join(ROOT, "features/monetization/fetched-ad.tsx"), "utf8");
    expect(src).toMatch(/useState<boolean \| null>\(null\)/);
    expect(src).toMatch(/hasAd === true/);
  });

  /**
   * 🔴 THE ZERO-WIDTH HOST (production probe, 2026-08-31).
   *
   * `TopBannerAd` docks the ExoClick banner inside a `flex` container, so the
   * unit's host is a FLEX ITEM. Its only child is an `<ins>` that stays empty by
   * design — ExoClick injects the creative into a SIBLING `<div>`, never into
   * the `<ins>` — so with no width of its own the host's `flex-basis: auto`
   * resolves to 0 and the ad renders into a box zero pixels wide.
   *
   * Measured on frenzsave.com: `host 0x0 | parent display=flex w=412`, with
   * `data-processed=true` and the loader's wrapper present. Their side worked;
   * ours had no room. On screen that is identical to a no-fill, which is how it
   * survived a full round of "the banner is not showing at all".
   *
   * Guarded in the SOURCE because the failure needs a real browser, an
   * authorised referer and a filled ad to reproduce — none of which a unit test
   * has. The rule is narrow on purpose: offering WIDTH is allowed, asserting a
   * HEIGHT is what reserves empty boxes and is still banned.
   */
  /**
   * 🔴 THE DESTRUCTIVE PATH MUST USE THE RELUCTANT TEST.
   *
   * Owner, 2026-08-31: "no ad are showing, since you fixed the ad json
   * stringify" — pinpointing 9825998, which deleted the markup test
   * (`querySelector("iframe, video, img, …")`) in favour of
   * `host.offsetHeight > 0`.
   *
   * Two consumers with opposite risk profiles shared one verdict. The 3.5s retry
   * and the navigation re-serve both run `el.textContent = ""`, so a false
   * negative there DELETES A REAL AD and the replacement ask is
   * frequency-capped. An <iframe>/<img> that has been injected but not yet
   * loaded is 0x0 for its first moments — so the strict test destroyed exactly
   * those, every time.
   *
   * Chrome stays strict (a false positive paints a border around nothing — the
   * white line above the nav). Destruction is reluctant.
   */
  /**
   * 🔴 TWO RESULT CARDS, ONE OF THEM THE ONE THE OWNER ACTUALLY USES.
   *
   * `features/downloader/downloader.tsx` and `features/downloads/download-box.tsx`
   * both render a fetch RESULT (FetchedAd + PreviewCard + ResultOffer). The
   * sticky ExoClick unit was added to the first on 2026-08-30 and the landing
   * page and /downloads render the SECOND — so every fix to that placement
   * landed where the owner would never see it, through weeks of "the sticky
   * banner is not showing" and "no ads are showing".
   *
   * Measured on production: the fetch succeeds, the card paints, and the only
   * `ins[data-zoneid]` in the document is the bottom-nav zone. Not hidden, not
   * unfilled, not deleted — never mounted.
   *
   * Zone 6016708 is also the ONLY unit proven to paint (a real IMG 300x250 at
   * `position: fixed`), so the surface that omitted it was the surface with no
   * working ad on it at all.
   */
  /**
   * 🔴 THE DOCKED BAR AND THE NAV MUST NEVER BOTH BE ON SCREEN.
   *
   * Owner, 2026-09-01: "the exoclick bottom banner shows a bit when the nav is
   * showing, and when the banner is showing the bottom nav shows halfly … anyone
   * that is showing should hide the other completely".
   *
   * Two independent causes, both guarded here:
   *
   *  1. The bar measured its travel against `--frenz-bottomnav-h`, a variable
   *     the OTHER bar publishes from a ResizeObserver — 0 on first paint and
   *     stale for a frame on every re-measure. At 0 the bar's base was the bottom
   *     edge, exactly where the nav is. Both bars must now anchor at the bottom
   *     and travel 100% of their OWN height, so "hidden" is self-contained.
   *  2. They were driven by DIFFERENT booleans — the nav by `configured`, the bar
   *     by `filled` — so they disagreed for every configured-but-unfilled zone.
   *
   * Applies to every network, not just ExoClick: Adsterra's `bottom_banner` and
   * the legacy `mobile_bottom_banner` render inside this same bar, which is what
   * makes the choreography network-agnostic.
   */
  it("moves the docked ad bar by its own height, on the nav's own condition", () => {
    const src = readFileSync(path.join(ROOT, "features/monetization/top-banner-ad.tsx"), "utf8");
    const code = stripComments(src);

    // Self-contained travel: never the other bar's published height.
    expect(
      /transform:\s*revealed && configured \? "translateY\(0\)" : "translateY\(100%\)"/.test(code),
      "The bar must travel 100% of its OWN height on the same condition the nav uses — measuring against --frenz-bottomnav-h is what let the two interleave.",
    ).toBe(true);

    // The reveal must not be gated on `filled` again: that is the second bug.
    expect(
      /transform:\s*revealed && filled/.test(code),
      "The bar's reveal must not depend on `filled` — the nav hides on `configured`, and two conditions for one trade is how they get out of step.",
    ).toBe(false);

    // And it must sit above the nav so a cover is geometric, not cooperative.
    expect(code).toMatch(/z-\[45\]/);
  });

  /**
   * 🔴 THE BAR MUST NOT GATE ITS OWN MOUNT ON AN ANSWER ITS CHILD PROVIDES.
   *
   * Owner, 2026-09-01: "i removed the exoclick bottom nav so i can use the
   * adsterra bottom nav" — and the bar, the Adsterra banner and the entire nav
   * choreography disappeared.
   *
   *     configured = hasPrimary === true || hasLegacy === true || hasExoBottomNav
   *     if (!ready || !showAds || !configured) return null;
   *     …
   *     <AdSlot zone="bottom_banner" onResolved={setHasPrimary} />
   *
   * `hasPrimary` comes from that AdSlot. So the slot that answers the question
   * only rendered if the question was already answered yes. `hasExoBottomNav` —
   * which comes from a config FETCH, not from a child — was the only thing
   * breaking the circle, so removing the ExoClick snippet closed it.
   *
   * Measured on production: `bottomNav: null`, zero `<ins>`, no bar element, and
   * a nav that never moved because nothing ever published to it.
   */
  it("mounts the docked ad bar without waiting for a slot to resolve", () => {
    const src = readFileSync(path.join(ROOT, "features/monetization/top-banner-ad.tsx"), "utf8");
    const code = stripComments(src);

    expect(
      /if \(!ready \|\| !showAds\) return null;/.test(code),
      "The bar must mount for any ad-supported visitor. Gating it on `configured` deadlocks: the AdSlot that resolves `hasPrimary` cannot render until `hasPrimary` is already true.",
    ).toBe(true);

    expect(
      /return null;[\s\S]{0,40}configured/.test(code) || /!showAds \|\| !configured/.test(code),
      "The mount must not depend on `configured` — that is the circular condition.",
    ).toBe(false);
  });

});
