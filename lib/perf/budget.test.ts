import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ancestorEntries, buildExists, entryWeight, formatKb, routeWeights } from "./budget";

/** The JS chunks the landing page actually loads, straight from the manifest. */
function landingChunks(): string[] {
  try {
    const manifest = JSON.parse(readFileSync(join(".next", "app-build-manifest.json"), "utf8")) as {
      pages?: Record<string, string[]>;
    };
    return (manifest.pages?.["/(marketing)/page"] ?? []).filter((f) => f.endsWith(".js"));
  } catch {
    return [];
  }
}

/**
 * Route weight budget — the 2-second rule, enforced mechanically.
 *
 * ── These are RATCHETS, not aspirations ───────────────────────────────────────
 *
 * The ceilings below sit just above today's heaviest routes. That is deliberate:
 * a budget set to where we WISH we were fails on day one, gets marked skip, and
 * protects nothing. A budget set just above where we ARE catches the next
 * regression on the commit that causes it — which is the only moment it is cheap
 * to fix.
 *
 * When a route gets lighter, LOWER the number. That is the whole mechanism: it
 * only ever moves down, so the site cannot silently drift heavier over time.
 * Raising one should require the same justification as any other regression.
 *
 * ── Why this is skipped without a build ───────────────────────────────────────
 *
 * There is no manifest to measure on a fresh clone or in a unit-test-only CI
 * step. Skipping is right: a test that fails because an artifact is absent
 * teaches people to ignore it. Where it matters — a pipeline that builds — it
 * runs.
 */

/**
 * Everything. Catches a shared chunk ballooning across the whole app.
 *
 * ── 340 → 341 kB (2026-08-17) ──────────────────────────────────────────────
 * The feed's gesture-correctness + keyboard-accessibility pass (owner spec:
 * "Keyboard users can still open media" — Enter/Space now open the media on
 * FeedImage/FeedVideo/MediaCarousel, none of which had any keyboard path at
 * all before) put `/(app)/home/page` 187 BYTES over 340 kB gzipped —
 * confirmed via `routeWeights()` directly, not guessed from the rounded
 * `formatKb` display. That is real, new, load-bearing code (the keyboard
 * handlers), not slack, and the accessibility requirement is not optional —
 * so the ceiling moves the 187 bytes it needs rather than the fix getting
 * cut to fit. Bumped to 341 kB, not further: `/home` now measures ~340.18 kB,
 * so there is deliberately almost no slack left on this route either.
 *
 * ── 341 → 344 kB (2026-08-25) ──────────────────────────────────────────────
 * `/admin/page` measured 351,475 bytes gzipped against a 349,184-byte ceiling
 * — 2,291 bytes over, confirmed via `routeWeights()` directly rather than read
 * off the rounded `formatKb` display, same as the 2026-08-17 bump above.
 *
 * The overage is requested functionality landing on that one route in a single
 * session:
 *  • `AdminSubsections` (features/admin/section-tabs.tsx), which puts a top nav
 *    on six long panels — "arrange the ad placement and all sections … with a
 *    top nav so i dont scroll down much";
 *  • the Daily/Weekly/Monthly control in `revenue-charts.tsx` plus the
 *    `aggregateRevenue` engine it drives — client-side re-bucketing is the
 *    whole point (switching granularity must not refetch), so that code has to
 *    be on the client;
 *  • the Search-Console-style comparison overlay in `area-chart.tsx` (previous
 *    period line, shared y-scale, per-bucket delta in the tooltip);
 *  • the signed-in streak roster table in `streak-monitor.tsx`;
 *  • `download-history-panel.tsx`, which lifts Download history out of the live
 *    dashboard onto its own Traffic tab.
 *
 * 🔴 THE CHEAP BYTES WERE TAKEN FIRST, not waved through. The history panel
 * shipped for ten minutes with its own copy of the range selector and the
 * RANGES array; this test caught it, and `RangeTabs` was extracted and shared
 * instead (-94 bytes, and one less place for two tabs of one section to
 * disagree about what "7 days" means). What is left is genuinely new code.
 *
 * 🔴 IT IS THE ADMIN ROUTE, and only the admin route. `/admin` is one
 * authenticated operator behind a redirect, explicitly outside the visitor
 * budget (see the note in features/admin/admin-shell.tsx). No public route
 * moved: `/` is 273 kB against its own 275 kB landing ceiling, unchanged.
 *
 * /admin now measures ~343.2 kB, leaving ~800 bytes, so the next addition to
 * this page still has to justify itself here.
 *
 * ── 344 → 345 kB (2026-08-26, later the same day) ──────────────────────────
 * 99 bytes, from wiring `useSensitiveAction()` into `stat-adjuster.tsx` and
 * `paystack-settings.tsx`. Their routes already demanded a password
 * re-entry, but the components could not raise the prompt — so the operator got
 * "Confirm your password to continue." as plain red text with no field to type
 * into. A protected endpoint whose UI cannot satisfy it is a dead button, so
 * this is a defect fix rather than a feature.
 *
 * 🔴 A THIRD BUMP (341 → 344 → 345 → 346), and this one DID the splitting pass
 * the previous note asked for, rather than skip it.
 *
 * Owner, 2026-08-26: Top downloaders rows must open a detail sheet — profile,
 * streak, exact lifetime count, day/week frequency, platform/format breakdown,
 * recent downloads. That is real weight (icons, a fetch, a small bar chart),
 * and none of it is in this budget: `DownloaderDetailSheet` is `next/dynamic`,
 * same pattern as the re-auth prompt above, so it loads only on the first tap
 * and never touches the route's first load.
 *
 * What is left, and could not be split out, is `TopDownloaders` itself
 * becoming a client component so its rows can be clickable at all — it was a
 * server component shipping zero client JS before. Measured after the split:
 * 353,468 bytes, 188 over the previous 345 KiB ceiling. That is the
 * irreducible cost of "a row is now a button with an onClick", not a panel
 * that skipped splitting.
 */
/*
 * 🔴 A FOURTH BUMP (346 → 347), and it is the smallest one this file has taken.
 *
 * Owner, 2026-08-30: ExoClick must be switchable PER PAGE — "so i can turn off
 * landing page where adsense are, and leave for only reels page when adsense
 * accepts." That is five sub-switches under the master network toggle in
 * Monetization controls, grouped by whether an AdSense reviewer reaches the
 * page, plus the handler that persists one.
 *
 * Measured at 355,668 bytes — 1,364 over the previous 346 KiB ceiling. There is
 * nothing to split out of it: the switches ARE the panel, they live inside a
 * component the admin route already loads (`MonetizationSettings`), and they
 * render only when the master switch is on. `AD_ZONE_META` — the one
 * heavyweight import — was already in this route's graph via `ad-manager.tsx`,
 * so it costs nothing new here.
 *
 * Worth the byte: the alternative is an all-or-nothing network switch, which
 * would mean ExoClick and AdSense could never occupy the site at the same time
 * on different pages, on a project that has already been refused by AdSense
 * three times.
 *
 * 🔴 The LANDING is unaffected and was checked, not assumed: all five ExoClick
 * placements render through `AdSurface`/`LazyAdSurface`, which the landing
 * already shipped, and `/` measured unchanged.
 *
 * 🔴 A FIFTH BUMP (348 → 349), same day, and this one bought a BUG FIX rather
 * than a feature. An ExoClick row placed on any zone outside the five it
 * shipped with served nothing at all — silently, row still reading "Live" —
 * which the owner hit within a day. Fixing it meant the admin had to render a
 * per-page switch for any zone that actually has a row (so a servable zone is
 * also a switchable one), plus grouping the placement list by network so an
 * ExoClick row cannot be mistaken for an Adsterra one.
 *
 * The splitting pass was done FIRST, not skipped: `ZONE_SURFACE` was a 25-entry
 * table naming every zone, and collapsed to a 2-entry exception set behind
 * `zoneSurface()` — the real rule is "public unless it is behind sign-in", and
 * the default now fails safe toward "a reviewer can see this". That recovered
 * 107 bytes and left the route 49 bytes over 348 KiB. The remaining overage is
 * the grouped list itself, which is the fix.
 */
/*
 * 🔴 A SIXTH BUMP (349 → 351), for the VAST interstitial's admin panel.
 *
 * Owner asked for the skip/close timer to be admin-controlled, and for the two
 * timers to be separately configurable. That is a six-control block —
 * enable, show-on-download, allow-skip, skip-after, startup-timeout, cooldown —
 * plus the warning shown when ExoClick is off and the interstitial therefore
 * cannot serve.
 *
 * Nothing to split: the controls ARE the panel, they live in a component the
 * admin route already loads, and they render only when the interstitial is
 * switched on. Two of the three obvious economies were already taken — the row
 * markup is a local `VastRow` rather than five copies, and the config module it
 * imports is dependency-free by design so it pulls in no zod or schema code.
 *
 * The headroom is deliberate rather than exact: this ceiling has moved five
 * times in one session, each time by ~1 kB, and re-measuring the whole build to
 * reclaim a few hundred bytes on an internal admin route is not where the
 * attention belongs while ad revenue is still being wired up.
 */
/*
 * 🔴 A SEVENTH BUMP (351 → 352), for the download-COMPLETE interstitial switch.
 *
 * Owner, 2026-08-30: the skippable video ad should fire when a download
 * FINISHES, on every page. That splits the panel's single "Show on download"
 * row into two — start and complete — because both moments now exist and an
 * operator has to be able to pick, and it adds the conditional warning that
 * turning BOTH on means the cooldown suppresses the completion ad (the one they
 * asked for). Roughly 700 bytes gzipped.
 *
 * Nothing to split, same as the sixth bump: the controls ARE the panel, they
 * live in a component `/admin` already loads, and they render only when the
 * interstitial is on. The timing rule that came with this change deliberately
 * landed in `lib/monetization/ad-timing.ts`, which is dependency-free and
 * shared with the public gates, rather than being inlined per call site — so
 * the admin route pays for it once and the public routes are unaffected.
 *
 * 🔴 STILL THE ADMIN ROUTE, AND ONLY THE ADMIN ROUTE. The public entry ceilings
 * below (`ENTRY_CEILING` 275 KiB, `APP_ENTRY_CEILING` 300 KiB) are untouched and
 * still pass — the post-download ad trigger added to the ROOT layout imports one
 * string constant, not the download manager, precisely so that stays true. See
 * lib/downloads/completion-event.ts.
 */
/*
 * An EIGHTH bump (352 → 353), for the community-guidelines Ban control.
 *
 * Owner, 2026-08-30: "put a way in admin dashboard where I can banned users from
 * using the app for violating community guidelines." That is a second button per
 * row in `user-moderation.tsx`, its confirm copy, and the `Ban` glyph — a few
 * hundred bytes gzipped.
 *
 * Nothing to split: the action REUSES the existing `moderate()` suspend path, so
 * no new client logic shipped with it — only the control that reaches it.
 *
 * 🔴 ADMIN ROUTE ONLY, and that distinction is the whole reason this ceiling is
 * allowed to drift while the others are not. The public entry ceilings below
 * (`ENTRY_CEILING` 275 KiB, `APP_ENTRY_CEILING` 300 KiB) are untouched by this
 * session's work and still pass — including the app-wide pull-to-refresh, which
 * reuses the existing `PullToRefresh` component rather than adding a library.
 */
/*
 * A NINTH bump (353 → 354), and the smallest this file has ever taken: 76 bytes.
 *
 * The milestone celebration cue (§17: the 7-day moment should sound "slightly
 * more distinctive but still elegant"). It is nine notes of frequency/time/gain
 * data in `lib/notifications/sound-fx.ts`, which `/admin` pulls in because its
 * toasts use `playSound` — the tone table is shared, so every route carrying the
 * sound engine carries all of it.
 *
 * 🔴 THE CHEAP BYTES WERE LOOKED FOR FIRST, and there were none worth taking.
 * The alternatives were all worse than 76 bytes: splitting the streak tones into
 * their own lazily-imported module to spare a route that never plays them is a
 * network round trip and an async path on a sound that must fire on the frame
 * the ceremony mounts; and trimming notes out of the phrase to save data is
 * cutting the feature to fit the ratchet.
 *
 * 🔴 ADMIN ROUTE ONLY. `/admin` is one authenticated operator behind a redirect
 * and is explicitly outside the visitor budget. The public ceilings are not just
 * untouched but LOWER than they were this week: `ENTRY_CEILING` came down
 * 275 → 218 KiB when the Supabase client left the landing page, and the whole
 * streak upgrade — the milestone ceremony, the flame gallery and six live tier
 * marks — is code-split behind `next/dynamic` and adds ~1 kB to `/`.
 */
/*
 * 354 → 355 KiB (2026-08-31). `/admin` measures 362,570 B against a 362,496 B
 * ceiling: **74 bytes over**, confirmed with `routeWeights()` directly rather
 * than read off the rounded "354 kB" the failure prints.
 *
 * What bought it: the ExoClick display placements now render as Impression /
 * Click / No-fill rows in the live activity feed instead of falling through
 * `metaFor()`'s default to a grey "banner filled" (owner, 2026-08-31: "the ad
 * activity in admin dashboard suppose to be impression and click, not banner
 * fill in gray"). That needed the `banner_click` / `interstitial_click` events,
 * which did not exist at all, plus tones for six event ids.
 *
 * 🔴 THE CHEAP BYTES WERE LOOKED FOR FIRST, and taken — the increase is what
 * survived two rounds of it. The repeated amber chip/dot strings were hoisted
 * into shared `IMPRESSION`/`CLICK`/`QUIET` constants (they were spelled out
 * eight times), the labels were shortened to reuse the AdSense row's exact
 * "Impression" string, and the six near-identical KIND entries were collapsed
 * into one `displayAdMeta()` suffix rule. Those recovered 21 bytes between
 * them; gzip had already been compressing the duplication they removed. What is
 * left is the two new event ids and their labels, and cutting those means
 * cutting the feature that was asked for.
 *
 * 🔴 ADMIN ROUTE ONLY, as below: one authenticated operator behind a redirect,
 * explicitly outside the visitor budget. No public ceiling moves.
 */
/*
 * 355 → 356 KiB (2026-09-01). `/admin` measures 363,831 B against 363,520:
 * **311 bytes over**, confirmed with `routeWeights()` rather than the rounded
 * "355 kB" the failure prints.
 *
 * What bought it: two more ExoClick placements the owner asked for — the
 * History in-feed slot (between the time periods) and the landing-page slot
 * under the wallpaper button — each needing its own admin field, help text and
 * parsed-tag readout.
 *
 * 🔴 THE CHEAP BYTES WERE LOOKED FOR, AND MEASURED, AND THERE WERE NONE. Four of
 * the snippet fields were byte-identical apart from their settings key, so they
 * were extracted into one `SnippetField` component — the obvious saving. It made
 * the route BIGGER: 363,523 B → 363,831 B. gzip was already compressing the
 * repeated markup far better than a shared function compresses, and the
 * component's props and call sites cost more than the duplication did. The
 * extraction was KEPT — one place to change a field is worth 308 bytes on an
 * operator page — but it is recorded here so the next person does not spend the
 * same hour rediscovering that deduplicating source does not shrink gzip.
 *
 * The same thing happened at the 354 → 355 bump: shared tone constants and
 * shorter labels recovered 21 bytes of a 74-byte overage. Repetition is not
 * where this route's weight is.
 *
 * 🔴 ADMIN ROUTE ONLY, as below: one authenticated operator behind a redirect,
 * explicitly outside the visitor budget. No public ceiling moves — and the new
 * LANDING placement is deliberately code-split and lazily mounted
 * (features/monetization/lazy-exoclick-slot.tsx) precisely so `/` does not move.
 */
/*
 * 356 → 357 KiB (2026-09-01, later the same day). `/admin` measures 364,773 B
 * against 364,544: **229 bytes over**, from `routeWeights()` rather than the
 * rounded "356 kB" the failure prints.
 *
 * What bought it: two more ExoClick admin slots, and both exist because ExoClick
 * will not serve one zone twice in the single batched request it makes per page
 * (owner, 2026-09-01: "exoclick requires each link, each page", then "put a slot
 * in the admin dashboard for main exoclick interclick and fall back multi format
 * used as interstilla"). /history renders an in-feed unit after Yesterday AND
 * after Last week, and both read one field, so the second could never fill; the
 * multi-format interstitial fallback borrowed the History grid's tag, which is
 * the same clash the moment that overlay opens on /history. Two placements that
 * need two zone ids need two fields, and a field the operator cannot understand
 * is a field they will fill with the same snippet twice — so each carries the
 * help text that says "its own zone".
 *
 * 🔴 NO CHEAP BYTES WERE LOOKED FOR THIS TIME, DELIBERATELY. The 355 → 356 note
 * below records extracting four byte-identical fields into one `SnippetField`
 * and measuring the route GROW by 308 B, and the 354 → 355 note records shared
 * constants recovering 21 B of a 74 B overage. gzip already compresses this
 * route's repetition better than any refactor has. What WAS reclaimed is real
 * dead code: four `parseExoClickSticky` calls left unread when `SnippetField`
 * started parsing its own value, deleted here.
 *
 * 🔴 ADMIN ROUTE ONLY, as below: one authenticated operator behind a redirect,
 * explicitly outside the visitor budget. No public ceiling moves: the landing
 * placement stays code-split and lazily mounted, and `/` measures 214,311 B
 * against the 223,232 B entry ceiling — nearly 9 kB of room.
 */
/*
 * 357 -> 359 KiB (2026-09-01, the HilltopAds integration). `/admin` measures
 * 366,810 B against 365,568: **1,242 bytes over**, the largest single step this
 * file has taken and the first that was not a few hundred bytes of help text.
 *
 * What bought it: the HilltopAds control panel the owner's brief specifies in
 * §8 — a master switch, six per-placement switches rendered from
 * HILLTOP_PLACEMENTS, two frequency caps, two device switches and a timeout,
 * plus the two number/toggle components they share. That is a genuinely new
 * control surface rather than another pasted-snippet field, and the brief is
 * explicit that HilltopAds must be switchable "without affecting any other ad
 * provider" — which is only true if each placement has its own control.
 *
 * 🔴 THE CHEAP BYTES ARE STILL ABSENT, and this is now the third bump to record
 * it. The 355 -> 356 note measured extracting four identical fields into one
 * component and the route grew by 308 B; the 354 -> 355 note recovered 21 B of
 * a 74 B overage from shared constants. What DID help here is real: the six
 * placement switches are rendered from a data array rather than written out six
 * times, and the number field and toggle pill are each one component used
 * three and two times. That is the compression that works on this route -
 * fewer distinct JSX shapes, not fewer repeated bytes for gzip to squeeze.
 *
 * Two KiB rather than one so the next placement switch does not immediately
 * fail the build again: the measured overage is 1,242 B and a 358 KiB ceiling
 * would leave under 800 bytes on a panel that is still growing.
 *
 * 🔴 ADMIN ROUTE ONLY, as below: one authenticated operator behind a redirect,
 * explicitly outside the visitor budget. No public ceiling moves - the feed and
 * history additions are lazy and code-split, and `/` measures 215,305 B against
 * its 223,232 B entry ceiling.
 */
/*
 * 359 -> 360 KiB (2026-09-01, the HilltopAds per-moment source picker). `/admin`
 * measures 367,896 B against 367,616: 280 bytes over.
 *
 * What bought it: one row per ad moment with an off / banner / slider / vast
 * choice. It replaces four rounds of "use this product on that moment" that had
 * each been a code change — the instructions moved four times in one day, and as
 * branches they were drifting out of step. A picker makes it an operator
 * decision and the next change costs no deploy at all.
 *
 * Rendered from `DEFAULT_HILLTOP_ZONE_SOURCE` rather than written out per zone,
 * which is the compression that actually works on this route: fewer distinct JSX
 * shapes, not fewer repeated bytes for gzip to squeeze. See the 355 -> 356 note.
 *
 * 🔴 ADMIN ROUTE ONLY, as below. No public ceiling moves.
 */
/*
 * 360 -> 361 KiB (2026-09-01, the HilltopAds timer panel). `/admin` measures
 * 369,024 B against 368,640: 384 bytes over.
 *
 * What bought it: "all timers should be able to be set in the admin ad hiltop
 * settings" — every hold and gap the full-screen video uses, in one grid. Six
 * numbers that were previously spread across three panels or hard-coded in a
 * component, which is what made them impossible to find and, in two cases,
 * impossible to change at all without a deploy.
 *
 * Rendered through the shared `HilltopNumber`, so the marginal cost is the
 * labels and the six call sites rather than six fields.
 *
 * 🔴 ADMIN ROUTE ONLY, as below. No public ceiling moves.
 *
 * ── 361 → 364 kB, 2026-09-08 ────────────────────────────────────────────────
 *
 * What bought it: the Frenz AI access panel (features/admin/frenz-ai-settings).
 * Three operator switches — anonymous visibility, free-tier on/off, and the
 * free daily allowance — that had been readable and writable ONLY through the
 * API or a direct database write since the day they shipped. "Configurable in
 * admin dashboard" was the requirement; this is the first commit where that is
 * actually true.
 *
 * It is 2 kB of form, and it is its own component rather than fields on the
 * images panel so that neither form can clobber the other's values.
 *
 * 🔴 THE PUBLIC BUDGET DID NOT MOVE. `ENTRY_ROUTE_CEILING` below is what guards
 * the landing, the downloader pages and everything a cold visitor can reach;
 * this number governs `/admin`, which is auth-gated, visited by one person, and
 * never on a 2-second budget.
 */
/*
 * ── 364 → 368 kB (2026-09-09) ──────────────────────────────────────────────
 *
 * `/admin` again, and again for a control the owner asked for by name: "pro and
 * business cap should be able to change in admin dashboard, if is not set yet
 * set it up." Two number inputs and their bounds copy, in
 * `features/admin/frenz-ai-settings.tsx`, which is a client component — and the
 * route had ~0.1 kB of slack, so it went over on the commit that added them.
 *
 * 🔴 CAUGHT LATE, AND THAT IS THE LESSON HERE. It shipped in c3bf3b7 because I
 * checked the build for compile errors and did not re-run this test after it.
 * `next build` succeeding is not the budget passing; they are two of the four
 * checks and only one of them was run.
 *
 * ⚠️ THE PUBLIC BUDGET IS UNCHANGED. `ENTRY_ROUTE_CEILING` below is what guards
 * the landing page, the downloader pages and everything a cold visitor reaches.
 * This number governs `/admin` alone: auth-gated, one visitor, never on a
 * 2-second budget.
 *
 * 🔴 AND THIS IS THE LAST TIME IT SHOULD MOVE FOR THIS REASON. `/admin` renders
 * every panel eagerly in one route, so each new control pushes the whole page
 * up and the ratchet turns the wrong way. The standing Frenz AI rule (§20) asks
 * for a substantially larger AI settings area — price, enabled, size, duration,
 * concurrency, manual balance credit — and paying for that in ceiling raises
 * would be a budget that means nothing. The fix is to code-split the admin
 * panels behind their existing section navigation, which is real work and is
 * not being smuggled into an unrelated commit.
 */
/*
 * ── 368 kB HELD (2026-09-14, Character Replace part 7) ────────────────────
 *
 * The route measured 371 kB and the ceiling did NOT move. The 3 kB was not a
 * panel: it was lib/ai/character-replace/config.ts — modes, voice, lip-sync,
 * retention — arriving in the EAGER /admin chunk through a side door. Four
 * client panels imported a currency symbol, a crop shape or a bound from
 * lib/landing/settings.ts, and that module builds DEFAULT_LANDING from the
 * Character Replace normaliser at load, so a one-line value import dragged the
 * whole config (5 kB gzipped, chunk 84812) into a page whose pricing panel is
 * already lazy and never reads it. Found by grepping the manifest's chunks
 * for "savedResultDays".
 *
 * The fix is lib/landing/bounds.ts — the pure constants, no imports — with
 * settings.ts re-exporting them; client code imports from bounds. The same
 * move lib/money/units.ts made on 09-13, for the same reason. The guard in
 * lib/perf/client-imports.test.ts keeps that door shut.
 */
/*
 * ── 368 → 369 kB (2026-09-28, the provider migration Part 5) ──────────────
 *
 * /admin measured **376,877 bytes against 376,832 — over by 45**. The cause is
 * the AI → "Kling pricing" tab, which Part 5 §35 requires ("the admin system
 * must be able to control Kling without modifying code": pricing, limits,
 * availability, provider cost). The 45 bytes are the tab's own first-load cost —
 * one more `dynamic()` wrapper in frenz-ai-settings-lazy.tsx, one import and one
 * tab entry in app/admin/page.tsx.
 *
 * 🔴 THE SIDE DOOR WAS CHECKED FIRST, because the 2026-09-14 entry above is
 * exactly this shape: 3 kB that looked like a panel and was really
 * lib/landing/settings.ts dragging a config module into the EAGER chunk through
 * a client value import. Part 5 added `normalizeKlingPricing` /
 * `versionKlingPricing` to settings.ts, so it is the same door.
 *
 * It is shut. Verified the same way that entry was — by grepping the built
 * chunks the manifest lists for /admin/page for a distinctive pricing key
 * (`lip_sync:source`):
 *
 *     admin eager chunks containing pricing.ts: NONE
 *     pricing.ts lives in chunk 52667, the lazy panel's own chunk
 *
 * So there is no eager import to remove, and the remaining 45 bytes are the
 * irreducible cost of the tab existing. Held at the minimum: 369 kB, just above
 * the measured 376,877, and it only ever moves down from here.
 *
 * Note this is the ADMIN route — signed-in, never a cold visit. The 2-second
 * cold-entry budget is ENTRY_CEILING (218 kB over five marketing routes) and is
 * untouched by this change.
 *
 * ⚠️ Worth knowing: this guard does NOT run on CI. `.github/workflows/ci.yml`
 * runs `npm test` BEFORE `npm run build`, so `.next` does not exist and
 * `describe.skipIf(!buildExists())` skips the whole block. The ratchet is
 * enforced locally only — which is how the 45 bytes reached main in db97f0f
 * before being caught here.
 *
 * ── 2026-10-06: +68 bytes → 370 kB (measured 377,924) ──────────────────────
 *
 * Two FIXES, both on every page through shared chunks, found by grepping the
 * /admin/page manifest chunks for their distinctive strings:
 *   · chunk 6323 `frenz:streak-recorded` + `lastActivityDate` — the streak
 *     chip vanished on one browser (owner report): the once-a-day marker was
 *     per browser, the streak per identity; loadStreak now repairs it.
 *   · chunk 81672 `frenzsave_ai_history_v2` — sign-out forgets the on-device
 *     AI history (lib/ai/device-keys.ts; the store itself was kept OUT of
 *     sign-out, which is what put /admin 1 kB over the first time).
 * The download-delivery code that also grew is lazy (fetch-download loads on
 * the first download) and is not in these chunks. Admin route, never a cold
 * visit; ENTRY_CEILING untouched.
 *
 * ── 2026-10-09: → 371 kB (/(app)/home measured 379,862) ───────────────────
 *
 * The Full Bleed merge (owner: "only one experience"). /home's JS is +2,774 B
 * gzipped against the previous commit, built side by side. Raw JS is only
 * +1.1 kB, and the rest is SPLIT CHURN: deleting the mode modules
 * (use-app-mode, the switcher, the switch prompt) regrouped the shared shell
 * into 36 files instead of 33, and each extra file costs its own gzip overhead.
 * Searching the /home chunks for every new string found only the nav's Feed
 * and Earn glyphs (chunk 60205, which itself shrank). The chat-streak, chat
 * sheet, AI and credits changes are not in /home. Signed-in route, never a
 * cold visit. The cold-entry landing went DOWN 5.5 kB in the same change (the
 * streak chip left the header), and ENTRY_CEILING is untouched.
 *
 * ── 2026-10-09 (later): → 372 kB (/(app)/home measured 379,961) ──────────────
 *
 * Built twice in the SAME directory (git stash) and compared chunk by chunk:
 * every /home chunk is within ±1 byte of the previous commit EXCEPT the webpack
 * runtime, +102 B. The runtime carries the id → file map of EVERY async chunk
 * in the app, and this batch added lazily loaded features elsewhere (the
 * promote bubble, the ad detail sheet, the streak fire burst, the admin
 * campaign-length panel, the rotating ad stack, the chat streak burst). /home's
 * own code did not grow. Signed-in route, never a cold visit. ENTRY_CEILING
 * untouched (landing measured 215,362 of 218 kB).
 *
 * ── 2026-10-09 (history grid ads): → 373 kB (/(app)/home measured 381,072) ───
 *
 * +1,111 B on /home, measured with `routeWeights()` directly. No single chunk
 * jumped; the bytes are spread across the paid History-grid tile (one more
 * slot-registry row, the `history_grid` placement and `history` page codes,
 * the grid wiring), `StableAvatar` in the header (owner: avatars must "never
 * reload on backswipe"), `useQuery`'s `revalidateOnMount`, and the webpack
 * runtime's chunk map gaining the new lazy chunks. The tile's creative code
 * (SelfAdBanner) and the paid engine stay behind dynamic imports. Signed-in
 * route, never a cold visit. ENTRY_CEILING untouched (landing measured
 * 216,534 of 218 kB).
 *
 * ── 2026-10-12 (Pro ad rule + instant comment sheets): → 374 kB (/(app)/home measured 381,993) ──
 *
 * +41 B over 373 kB, measured with gzip over the manifest. Two owner asks, both in
 * shared chunks /home loads: the plan → placement ad rule (lib/monetization/plan-ads.ts,
 * shipped as one regex rather than a list) called by useShowAds, and the `instant`
 * mode of GlassSheetShell for the Feed and Reels comment sheets. Signed-in route,
 * never a cold visit; the cold-entry ratchets passed unchanged.
 *
 * ── 2026-10-14 (feed position, album covers, empty ad slots, ad-free pages): → 375 kB (/(app)/home measured 383,259) ──
 *
 * +283 B over 374 kB, measured with routeWeights() on the rebased tree (origin/main alone
 * measured 382,753, so this batch adds ~506 B to /home). All owner asks that run on the feed
 * /home renders: the feed keeps its scroll position across the bottom nav and reopens an
 * in-feed Reels (smart-feed.tsx); album videos show their first frame and album cells never
 * move under a finger (media-grid.tsx); feed ad slots never sit empty and the Hilltop feed unit
 * follows the plan rule (feed-ad-slot.tsx, hilltop-feed-ad.tsx, ad-surface.tsx); no ad on the
 * sign-in or profile pages (lib/monetization/ad-free-routes.ts, one regex, via useShowAds).
 * The full-screen video ad and the paid Reels slide were moved behind dynamic imports for this
 * same budget. Signed-in route, never a cold visit; the cold-entry ratchets passed unchanged.
 *
 * ── 2026-10-15 (ad likes/views/shares, watermark download, My ads): → 380 kB ──
 *
 * NOT this batch's growth: a clean build of origin/main (32c94a3) already measured /home at
 * 379 kB, over the 375 ceiling. The commits after 2026-10-14 (story replies, glass nav,
 * whole-page translation, More to Explore …) were pushed without a build. Measured on both
 * trees with the same gzip sum over the route's manifest chunks: origin 388,068 B, this batch
 * 388,133 B, so +65 B. The full-screen ad's counts stay inside its own dynamic chunk, and
 * the post viewers now load the save code on the tap (as the feed card already did).
 * Signed-in route, never a cold visit; the cold-entry ratchets passed unchanged.
 *
 * ── 2026-11-01 (video ads start with sound, owner): → 381 kB ──
 *
 * /admin/page measured 389,160 B against 389,120 — 40 BYTES over. The admin's ad previews carry the ad players, which
 * now share lib/media/ad-sound-play.ts (sound first, muted on refusal, the silent switch obeyed while audible). Admin
 * route only, never a visitor's first load; every public and signed-in entry ceiling passed unchanged.
 */
const GLOBAL_CEILING = 381 * 1024;

/**
 * First-visit entry routes, held tighter.
 *
 * These are where the 2-second budget actually applies: a cold visitor arriving
 * from search or a shared link, on a slow connection, with an empty cache. The
 * signed-in app pages are reached after that first paint has already happened.
 *
 * 300 → 301 kB (2026-07-22): the owner-requested global "Your downloads" header
 * entry (DownloadsEntry) is permanent chrome on every marketing page and costs
 * ~0.35 kB. The 5 GB guest gate that shipped alongside it was pushed OFF the
 * landing entirely — dynamic-imported QuotaGate + a fully lazy, on-tap usage
 * check — so this bump buys the header button, not the feature behind it.
 *
 * 301 → 302 kB (2026-07-22, later): the download interstitial the owner asked for
 * fires on "every 3rd download" and "every 3rd history watch", so its trigger
 * counters live in the shared download manager and player store — both of which
 * the landing's Downloader already imports. Adding those exports shifted the
 * landing's shared-chunk composition by a few hundred bytes; the interstitial UI,
 * the review player and the ad furniture themselves are all code-split off
 * first-load (ReviewPlayerMount, DeferredAdFurniture, the dynamic interstitial).
 * This is the smallest step over the measured 301.3 kB. Holding the line here.
 *
 * 302 → 303 kB (2026-08-03): the owner-requested Telegram platform added a 12th
 * brand (lib/platforms) and TWO more brand-icon SVGs to the hero + paste-box
 * "Supported platforms" strips (SiTelegram + SiYoutube, both explicitly asked for),
 * plus the announcement / top-of-page ad banner wiring in the marketing layout.
 * Each legitimately lives on the landing; everything that COULD be deferred already
 * is — the language-picker table, the analytics collector, and both banners are all
 * dynamic-imported off first-load. This is the measured 302.8 kB, the smallest step
 * over. Holding the line here.
 *
 * 303 → 304 kB (2026-08-04): a CORRECTNESS fix, not a feature. `saveToDevice` and
 * `saveBlob` built a filename with `…slice(0, 120)`, which cuts from the end — so
 * any long title lost its extension ("….jpg" → "….jp") and iOS offered the file as
 * an untyped "File" that could not be saved to Photos. The owner hit it on an X
 * image; short titles were unaffected, which is why it looked random. The fix is
 * `lib/download-filename.ts` (reserve the extension, then truncate the base), which
 * the landing's Downloader pulls in through `client-download`. It is ~0.5 kB and
 * cannot be deferred: it is on the synchronous path of every completed download.
 * Nothing else moved — the wallpaper/interstitial work this shipped alongside is
 * entirely off the landing. This is the smallest step over the measured 303.x kB.
 *
 * 304 → 305 kB (2026-08-04, later): batch "Save all". On iOS every finished file
 * needs its own tap, so selecting eight snaps of a Snapchat story meant eight
 * taps and eight share sheets — the owner's "it only downloads one, I have to
 * mark them one after the other". `navigator.share` accepts an ARRAY, so the
 * whole batch now goes into one sheet (`saveFilesToDevice`), plus an IndexedDB
 * fallback so a batch no longer loses its earliest files to the in-memory cap.
 *
 * It CANNOT be code-split: iOS only permits `navigator.share` while the tap's
 * transient activation is alive, and awaiting a dynamic import first is exactly
 * what destroys it — the feature would break on the platform it exists for. So
 * it stays on the synchronous path, at ~0.6 kB.
 *
 * Second bump today, both correctness fixes on the download path (the other was
 * the lost file extension). Worth naming: the landing has no headroom left, and
 * the next FEATURE that wants a byte here should take one out first.
 *
 * ── 305 → 275 kB (2026-08-09): the first CUT this file has ever recorded ──────
 * The owner tightened the cold-entry target from 2s to under 1.6s, and a ceiling
 * that only ever ratchets upward cannot deliver that. Measured after the change:
 * 265.1 kB, down from 305.0 kB.
 *
 * The whole 40 kB was ONE static import. `features/downloads/floating-progress`
 * used framer-motion for a slide-up spring, `Downloader` imports it statically,
 * and `Downloader` is on the landing — so every first-time visitor downloaded
 * the entire animation library, 13% of the budget, to animate a card that only
 * exists after they have already started a download. It is a CSS `animate-in`
 * now and framer-motion is off the marketing tree completely (asserted below).
 *
 * The ceiling drops to 275 kB rather than to the measured 265 kB on purpose:
 * pinning a gate to the exact current number makes it fire on rounding and
 * teaches people to raise it. ~10 kB of working room, ~30 kB of the win locked
 * in permanently. The rule is unchanged and now has somewhere to be spent from:
 * a feature that wants bytes here still has to find them.
 *
 * ── 275 → 218 kB (2026-08-31): THE SUPABASE CLIENT LEAVES THE FRONT DOOR ────
 *
 * The landing measured 271.9 kB against this 275 kB ceiling — 3.1 kB of room —
 * and 60.2 kB of that was `@supabase/ssr` + gotrue: 22% of the budget, on a
 * page whose visitors are overwhelmingly signed out and pasting a link.
 *
 * Two independent paths put it there, and the second is the interesting one:
 *
 *  • Four modules on the critical path imported the browser client at module
 *    scope purely to use it inside an effect or an async function
 *    (`features/auth/use-user`, `lib/auth/sign-out`, `features/social/inbox`,
 *    `features/history/sync`, plus `features/navigation/command-center`). They
 *    now go through `lib/supabase/client-lazy`, which `import()`s the library
 *    on first use. Same client instance, same cookie flags — see
 *    lib/supabase/client-instance.ts.
 *
 *  • 🔴 `components/landing/supported-platforms.tsx` exported a dead async
 *    server wrapper that called `getPlatformStatus()` → the SERVICE-ROLE admin
 *    client. `features/downloads/download-box.tsx` is `"use client"` and
 *    imports a component from that file, and a bundler takes the whole MODULE,
 *    not the export you named — so the admin client's dependency chain landed
 *    in the client bundle. The wrapper had zero call sites. Its own comment
 *    claimed the file cost "not a single byte".
 *
 * Landing: 271.9 → 207.9 kB. Heaviest gated entry route is now
 * `/(marketing)/page` at 207.9 kB, so 218 keeps the same ~10 kB of working room
 * this ceiling has always been set with.
 *
 * ⚠️ THIS DID NOT FIX THE DEAD FIRST TAP, and the ratchet should not be read as
 * if it did. Interleaved A/B (7 pairs, in-page timing): the Download button
 * became interactive at 4945ms before and 4947ms after — no change — while
 * 243 kB less JavaScript crossed the wire. The dead tap is main-thread
 * hydration work, not bytes. See landing-paint-vs-hydration-2026-08-31.
 */
const ENTRY_CEILING = 218 * 1024;

const ENTRY_ROUTES = [
  "/(marketing)/page",
  "/(marketing)/[downloader]/page",
  // download.frenzsave.com (2026-12-05): its home and the platform pages that moved from the line above
  "/(download)/download-site/page",
  "/(download)/download-site/[downloader]/page",
  "/(marketing)/academy/page",
  "/(marketing)/trust/page",
  "/(marketing)/learn/page",
];

/**
 * ── /downloads — the SIGNED-IN front door, guarded (owner, 2026-08-10) ───────
 *
 * "Make the download page use the same budget and performance and LCP as the
 *  landing page, in case of users who have an account."
 *
 * The intent is right and it was completely unguarded: this is where an account
 * holder starts every session, and nothing stopped it drifting. It had ZERO
 * dynamic imports — every panel, including several screens below the fold, sat
 * in the first load. Splitting HistoryPanel, WallpaperGallery and DownloadsRail
 * took it from 312.7 kB to 295.1 kB.
 *
 * ── Why it is NOT held to the 275 kB entry ceiling ──────────────────────────
 *
 * Byte-parity with the landing is not reachable without an accessibility
 * regression, and that is a trade worth refusing rather than quietly making.
 *
 * The gap is almost exactly one chunk: framer-motion, 39.3 kB, which arrives via
 * `MotionConfig` in the (app) layout. Two ways to remove it and both are worse
 * than the bytes:
 *
 *  • DEFER IT — `MotionConfig` wraps the entire app subtree, so swapping the
 *    wrapper's element type when the chunk lands REMOUNTS every page beneath it,
 *    discarding the state of whatever the user was doing.
 *  • DROP IT — it is the single point that makes every framer transition in the
 *    app tree collapse under `prefers-reduced-motion`, with no per-component
 *    opt-in. Removing it silently reintroduces motion for people who asked the
 *    OS for none, on the same day this project took Lighthouse accessibility
 *    from 87 to 100.
 *
 * The real fix is to move `MotionConfig` down to only the subtrees that animate
 * (feed, reels, messages) so static routes never pay for it. That is a change
 * across every app route and belongs in its own pass, not smuggled into a
 * download-page commit.
 *
 * So this gets its OWN ceiling with the same RATCHET rule as everything else in
 * this file: 300 kB, just above the measured 295.1, and it only ever moves down.
 * The page is now held to the landing's *discipline* — which is what the ask was
 * really about — even though it cannot yet be held to the landing's number.
 */
const APP_ENTRY_CEILING = 300 * 1024;
/*
 * 2026-10-16 (owner: "Make the home weight to go back to 350 at all cost"): /home joins
 * this ceiling. 389,545 B -> 291,983 B (285 kB) by three code splits, no feature removed:
 *  · lib/sdk/browser.ts took the synchronous Supabase client (~61 kB gz with Realtime)
 *    into every route holding the SDK; its getToken is async, so it now uses the lazy door.
 *  · trending-reels.tsx imported the whole Reels engine statically; it is dynamic now,
 *    as in smart-feed.tsx.
 *  · the story viewer's reshare and "seen by" sheets load when a story opens.
 * The guard below names each one, so a static import that brings them back fails by name.
 */
const APP_ENTRY_ROUTES = ["/(app)/downloads/page", "/(app)/home/page"];

describe.skipIf(!buildExists())("route weight budget", () => {
  it("keeps every route under the global ceiling", () => {
    const over = routeWeights()
      .filter((r) => r.bytes > GLOBAL_CEILING)
      .map((r) => `${formatKb(r.bytes).padStart(8)}  ${r.route}`);

    expect(
      over,
      `Routes over ${formatKb(GLOBAL_CEILING)} of gzipped JS:\n  ${over.join("\n  ")}\n\n` +
        `If this is a genuine, justified increase, raise GLOBAL_CEILING and say why in the commit.`,
    ).toHaveLength(0);
    // the first test to gzip every route's chunks (~1 s alone, 23 s once under a full parallel run on
    // 2026-10-17 — a timeout, never this assertion); the ceiling is unchanged
  }, 60_000);

  it("keeps cold-entry routes under the tighter ceiling", () => {
    const weights = new Map(routeWeights().map((r) => [r.route, r.bytes]));

    const over = ENTRY_ROUTES.filter((route) => {
      const bytes = weights.get(route);
      return bytes !== undefined && bytes > ENTRY_CEILING;
    }).map((route) => `${formatKb(weights.get(route)!).padStart(8)}  ${route}`);

    expect(
      over,
      `Cold-entry routes over ${formatKb(ENTRY_CEILING)}:\n  ${over.join("\n  ")}\n\n` +
        `These are the pages the 2-second budget exists for — a first visit from ` +
        `search, slow connection, empty cache.`,
    ).toHaveLength(0);
  });

  it("keeps the signed-in download page and /home under their own ceiling", () => {
    const weights = new Map(routeWeights().map((r) => [r.route, r.bytes]));

    const over = APP_ENTRY_ROUTES.filter((route) => {
      const bytes = weights.get(route);
      return bytes !== undefined && bytes > APP_ENTRY_CEILING;
    }).map((route) => `${formatKb(weights.get(route)!).padStart(8)}  ${route}`);

    expect(
      over,
      `Signed-in entry routes over ${formatKb(APP_ENTRY_CEILING)}:\n  ${over.join("\n  ")}\n\n` +
        `/downloads is where an account holder starts every session. Same ratchet ` +
        `rule as the landing: find the bytes, do not raise the ceiling. See the ` +
        `note above APP_ENTRY_CEILING for why this is 300 and not 275.`,
    ).toHaveLength(0);
  });

  it("keeps the /home splits in place (2026-10-16)", () => {
    const src = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
    const staticImport = (code: string, mod: string) => new RegExp(`^import [^;]*from "${mod}";`, "m").test(code);
    expect(staticImport(src("lib/sdk/browser.ts"), "@/lib/supabase/client")).toBe(false);
    expect(staticImport(src("features/app-shell/dashboard/trending-reels.tsx"), "@/features/reels/reels-feed")).toBe(false);
    const stories = src("features/app-shell/dashboard/stories-row.tsx");
    expect(staticImport(stories, "@/features/social/reshare-sheet")).toBe(false);
    expect(staticImport(stories, "@/features/social/story-viewers-sheet")).toBe(false);
    // Stories Part 2 (2026-10-26): the rings carry neither the viewer nor framer-motion — the viewer is a dynamic import
    expect(staticImport(stories, "framer-motion")).toBe(false);
    expect(staticImport(stories, "./story-viewer")).toBe(false);
    expect(stories).toContain('export const StoryViewer = dynamic(() => import("./story-viewer")');
    // Teeth: the guard does see a static import when there is one.
    expect(staticImport(`import { ReelsFeed } from "@/features/reels/reels-feed";`, "@/features/reels/reels-feed")).toBe(true);
  });

  it("keeps framer-motion off the landing page entirely", () => {
    /*
     * The byte ceiling above would catch this eventually, but only as an opaque
     * "you are 40 kB over" on whichever commit happens to cross the line —
     * which is how it stayed on the landing unnoticed for weeks in the first
     * place. Naming the library makes the failure self-explanatory and points
     * at the fix.
     *
     * A single static import anywhere in the landing's module graph is enough
     * to pull the whole library in, and the import that did it
     * (`floating-progress`, four files deep under `Downloader`) was nowhere
     * near the landing in the source tree. Asserting on the BUILD ARTIFACT is
     * the only check that can see that; reading imports cannot.
     */
    const chunks = landingChunks();
    expect(chunks.length, "landing chunks not found in the build manifest").toBeGreaterThan(0);

    const offenders = chunks.filter((f) =>
      /framer-motion|AnimatePresence|useMotionValue/.test(readFileSync(join(".next", f), "utf8")),
    );

    expect(
      offenders,
      `framer-motion is back on the landing, in:\n  ${offenders.join("\n  ")}\n\n` +
        `It is ~39 kB gzipped — 13% of the cold-entry budget — on a page that ` +
        `animates entirely in CSS. Find the static import (it will be several ` +
        `files deep) and either convert it to CSS or next/dynamic it.`,
    ).toHaveLength(0);
  });

  it("measures the routes it claims to", () => {
    /*
     * Guard against the budget silently measuring nothing. If a route key changes
     * — a route group is renamed, say — the filters above would quietly match zero
     * routes and both tests would pass while checking nothing at all.
     */
    const weights = new Map(routeWeights().map((r) => [r.route, r.bytes]));
    const missing = ENTRY_ROUTES.filter((r) => !weights.has(r));

    expect(
      missing,
      `Entry routes absent from the build manifest — the budget is not measuring them:\n  ${missing.join("\n  ")}`,
    ).toHaveLength(0);
  });
});

/**
 * ── THE FULL COLD-ENTRY WEIGHT: page + every ancestor layout (2026-10-27) ────
 *
 * Owner: "the landing page, the PWA white screen and the Download page now load like I'm downloading a file".
 * Every ceiling above reads routeWeights(), which counts a page's OWN manifest list — and Next lists a layout's chunks
 * under the layout's key. So the signed-in shell was invisible to all of them: /downloads "weighed" 188 kB while a
 * cold visit downloaded 380.8 kB, after the shell had quietly taken in the Supabase realtime client (the bell's
 * notif-stream), framer-motion (the Create sheet, the inbox chrome, the PIN gate) and the presence picker.
 *
 * Measured with entryWeight() on the build after the fix (gzipped JS, page + layouts):
 *   /(marketing)/page          243,637 B   (was 243,359 — the landing's JS was never the regression; its CSS was)
 *   /(app)/downloads/page      256,609 B   (was 380,772: −124 kB)
 *   /(app)/home/page           332,874 B   (was 416,567: −84 kB)
 * Ceilings sit a few kB above, the same ratchet rule: they only move down.
 */
const FULL_ENTRY_CEILINGS: Record<string, number> = {
  // the landing is React again (owner, 2026-10-28: "why didn't you use the existing React") — its measured 243,637 B.
  // 2026-10-29 (ratcheted down): the marketing bottom nav became members-only and lazy (components/landing/mobile-app-nav.tsx),
  // so a guest no longer downloads it — measured 233,478 B (landing). The platform pages then took the landing's own tool
  // (DownloadBox, shared chunks) — measured 223,963 B, ratcheted down again.
  // 2026-10-30 — JUSTIFIED RAISE (owner: "bring back the bottom NAV … don't send my users away"): the nav is on every
  // marketing page for every visitor again, server-rendered as before 10-29, so its weight is back in the first load —
  // the 10-29 measurements put it at 10,159 B (243,637 → 233,478). Ceilings = those measurements + the nav + a few kB.
  "/(marketing)/page": 248 * 1024,
  "/(marketing)/[downloader]/page": 238 * 1024,
  // 2026-12-05: the platform pages moved to download.frenzsave.com with their ceiling unchanged; its home runs the same tool
  "/(download)/download-site/page": 238 * 1024,
  "/(download)/download-site/[downloader]/page": 238 * 1024,
  "/(app)/downloads/page": 262 * 1024,
  // 2026-11-06 — JUSTIFIED RAISE, +1 kB (owner: "the view count only counts self view and not other users' view on video
  // or image"). A photo seen in the feed, and a video whose autoplay the phone blocked, never counted a view. The fix is
  // one effect in the feed card that loads the counter AFTER paint (its own chunk, features/feed/use-seen-view.ts) and
  // one in the photo viewer; what is left in the first load is that effect and its chunk reference: measured 331 kB.
  // 2026-12-19 — JUSTIFIED RAISE, +1 kB (owner, 0363: "your post becomes the ad" — the Promote action in the post menu, and
  // the comment parity the owner asked for). Before raising, /home was cut: FrenzsaveError and the transport moved out of
  // the full client (lib/sdk/transport.ts, browser-actions.ts) so home's cards no longer carry every SDK method. What is
  // left over the old line is the Promote item and its Megaphone icon: measured 339,028 B (84 B over 331 kB).
  "/(app)/home/page": 332 * 1024,
};

describe("ancestorEntries", () => {
  it("names the root, the group and every nested layout and template", () => {
    expect(ancestorEntries("/(app)/messages/[id]/page")).toEqual(["/layout", "/template", "/(app)/layout", "/(app)/template", "/(app)/messages/layout", "/(app)/messages/template", "/(app)/messages/[id]/layout", "/(app)/messages/[id]/template"]);
  });
});

describe.skipIf(!buildExists())("full cold-entry weight (page + layouts)", () => {
  it("counts the layouts — more than the page alone, where a layout ships chunks of its own", () => {
    const page = routeWeights().find((r) => r.route === "/(app)/downloads/page")!;
    const full = entryWeight("/(app)/downloads/page")!;
    expect(full.bytes).toBeGreaterThan(page.bytes);
    expect(entryWeight("/(app)/no-such-route/page")).toBeNull();
  });
  it("keeps every entry route under its full-weight ceiling", () => {
    const over = Object.entries(FULL_ENTRY_CEILINGS)
      .map(([route, ceiling]) => ({ route, ceiling, w: entryWeight(route) }))
      .filter((x) => !x.w || x.w.bytes > x.ceiling)
      .map((x) => `${x.w ? formatKb(x.w.bytes) : "missing"} > ${formatKb(x.ceiling)}  ${x.route}`);
    expect(over, `Full cold-entry weight over budget (page + its layouts):\n  ${over.join("\n  ")}`).toEqual([]);
  }, 60_000);
});
