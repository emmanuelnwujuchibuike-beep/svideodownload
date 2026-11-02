import { minifyInline } from "@/lib/perf/inline-min";

/**
 * Boot splash — the real Frenz "F" mark, large and centered, baked into the
 * initial HTML so a genuine cold start or the post-login redirect never
 * flashes an empty page before content paints.
 *
 * CURRENT RULE (owner, 2026-08-02, revised again: "remove the F loader entirely if
 * it keeps coming to the browser … i don't want the F loader to show on any
 * switching"): the boot F loader is INSTALLED-PWA ONLY. A plain browser tab NEVER
 * shows it — not on a cold entry, a reload, a mode switch, or a sign-out. In the
 * installed PWA it still shows on a genuine cold launch and a fresh sign-in. (The
 * brief sign-in loader on the /login → app hop is a SEPARATE overlay — FLoaderOverlay
 * in auth-panel — not this boot splash.) The whole browser show-path is gated on
 * `standalone`, so nothing in a browser can ever reach it.
 *
 * The full decision, and why it's read from the Navigation Timing API rather
 * than a storage marker, is documented on `JS` below. Short version: a marker
 * can only express "the first boot ever", which is the rule this replaced.
 *
 * Also owner (2026-07-12): remove the purple/violet glow entirely — no
 * shadow or ambient color behind the mark, just the clean logo — and make it
 * noticeably bigger on the two moments it's allowed to show at all. The
 * previous glow's blur was reading as "the logo itself looks blurry."
 *
 * Uses the actual logo asset (`/brand/frenz-logo-splash.png`, 384x384 —
 * preloaded in app/layout.tsx's <head> so it's never the slow part).
 */
// PURE-CSS FAILSAFE (2026-07-17): `#frenz-boot` runs `frenz-boot-selfclear`,
// which at 8s sets `visibility:hidden` (`forwards` holds it). A hidden element is
// invisible AND lets clicks through to the page under it — so the app is usable
// even if the splash element itself never leaves. This is the ONLY dismissal path
// that does not depend on the inline boot script surviving.
//
// Why it's needed: the boot IIFE schedules its own 6s failsafe at the top level
// AFTER an if/else that can throw (a MutationObserver on an odd DOM, a
// hydration-mismatched node). If that throws, the 6s timer is never registered and
// the splash stays up forever — the "stuck until I refreshed again" the owner
// reported, and the same silent-failsafe-no-op fixed once before
// (messaging-stuck-loading, 07-15). A JS exception cannot stop a CSS animation, so
// this closes the hole for every cause at once.
//
// It animates ONLY `visibility` — deliberately NOT opacity/display, which the JS
// path drives (frenz-boot-out sets opacity:0, frenz-boot-off sets display:none).
// Touching those here would fight the real fade: an animation setting opacity:1
// for 0-99% would pin the splash opaque and BREAK the normal <1s dismissal until
// 8s. `step-end` holds `visible` (the synthesized start) untouched until the very
// end, so a JS dismiss at any time before 8s is completely unaffected and always
// wins (8s > the JS 6s). CSS only ever bites when JS didn't run at all.
const CSS = `
/*
  🔴 HIDDEN BY DEFAULT. THE SPLASH IS OPT-IN, NOT OPT-OUT.

  Owner, 2026-09-03: "the f loader is showing in the browser landing , and is
  very bad".

  It used to default to VISIBLE and rely on the head script adding
  \`frenz-boot-off\` before first paint. That is a race the markup can only lose:
  any path where the script does not reach its dismiss — an exception in a
  browser I did not anticipate, a CSP refusal, an extension, a parse hiccup —
  leaves a full-screen white overlay sitting on the landing page for the eight
  seconds the CSS failsafe takes. The failure mode was catastrophic and the
  success mode was merely correct, which is the wrong way round.

  So the default is now DISPLAY:NONE and the script must explicitly add
  \`frenz-boot-on\` to show it. A browser that never runs the script, or runs it
  and throws, shows nothing at all — the same outcome as a browser where
  everything works. Fail closed.
*/
#frenz-boot{display:none}
html.frenz-boot-on #frenz-boot{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:#ffffff;transition:opacity .4s ease;animation:frenz-boot-selfclear 8s step-end forwards}
html.dark.frenz-boot-on #frenz-boot{background:#050816}
html.frenz-boot-on.frenz-boot-out #frenz-boot{opacity:0;pointer-events:none}
html.frenz-boot-off #frenz-boot{display:none}
/*
  🔴 EVERY NUMBER BELOW MIRRORS public/launch.html's .fx__* RULES ON PURPOSE.
  The two surfaces run back to back on a PWA launch; if the mark size, the gap
  or the wordmark differ by even a few pixels, the handoff reads as a jump
  between two loaders instead of one continuous screen. Change one, change both.
*/
.frenz-boot__stack{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px}
/*
  🔴 frenz-boot-breathe REMOVED (2026-10-04). launch.html mark does not
  pulse, so a pulsing mark here was a visible difference at exactly the moment
  the two surfaces swap — it announced the handoff. It was also a continuous
  opacity animation on a full-screen overlay, which the performance brief rules
  out for its own reasons.
*/
.frenz-boot__mark{position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:22%;width:104px;height:104px;max-width:26vw;max-height:26vw}
/*
  🔴 THE LOGO PAINTS IN THE SAME FRAME AS THE LOADER (owner, 2026-10-29: "it should paint the brand logo first before
  the brand loader"). It was a lazy <img>: lazy means its load starts only after the first layout, so the first frames
  showed the wordmark and the sweeping bar around an EMPTY square. As a background it is requested the moment this rule
  applies — only under html.frenz-boot-on, i.e. only in the installed app, never in a browser tab — and the layout's
  high-priority preload (media display-mode:standalone) has already fetched it, so it is drawn with the very first frame.
*/
html.frenz-boot-on .frenz-boot__mark{background:url(/brand/frenz-logo-splash.png) center/cover no-repeat}
.frenz-boot__shine{position:absolute;inset:0;background:linear-gradient(115deg,transparent 40%,rgba(255,255,255,.65) 50%,transparent 60%);transform:translateX(-130%);animation:frenz-boot-shimmer 1.4s ease-in-out infinite}
/*
  The wordmark, ALREADY WRITTEN — no clip-path, no reveal. Same italic serif
  stack, same gradient and the same @supports guard as launch.html, including
  the fallback colour: background-clip:text without support renders invisible
  text, which on a full-screen splash is indistinguishable from the white screen
  this all exists to prevent.
*/
/*
  The same progress track launch.html carries. Without it this stack had two
  children where that one has three, so the block was shorter and the mark sat
  16px LOWER — a visible vertical jump at the handoff. Same size, same colours.
*/
/*
  The loader arrives a beat AFTER the logo (owner, 2026-10-29: "paint the brand logo first before the brand loader") —
  the same order launch.html keeps, so its held frame (logo + wordmark) runs straight into this one and the bar fades
  in rather than popping on at the hand-off.
*/
/*
  🔴 ONE LOADER, NOT TWO (owner, 2026-10-31: "it shows the brand loader first and then the woodmark and then back to the
  loader"). Zero layout space (margin-bottom = -(26px gap + 3px)), like launch.html, so the lockup never moves when the
  bar appears. Coming from launch.html the fade CONTINUES on launch.html's clock (--frenz-boot-track-delay, set by the
  script below from sessionStorage "frenz-fx-t0"; negative = already part-way in) instead of restarting from invisible.
*/
.frenz-boot__track{position:relative;width:132px;height:3px;margin-bottom:-29px;border-radius:999px;overflow:hidden;background:rgba(99,102,241,.16);animation:frenz-boot-fade .45s ease var(--frenz-boot-track-delay,.6s) both}
@keyframes frenz-boot-fade{from{opacity:0}to{opacity:1}}
.frenz-boot__bar{position:absolute;top:0;bottom:0;left:0;width:42%;border-radius:999px;background:linear-gradient(90deg,#3b82f6,#8b5cf6,#d946ef);animation:frenz-boot-sweep 1.15s cubic-bezier(.65,0,.35,1) infinite}
@keyframes frenz-boot-sweep{0%{transform:translateX(-115%)}100%{transform:translateX(255%)}}
.frenz-boot__word{font:italic 700 30px/1.08 Georgia,"Times New Roman","Hoefler Text",Didot,"Palatino Linotype",serif;letter-spacing:.004em;color:#4338ca}
/*
  ── 🔴 THE WRITTEN REVEAL LIVES HERE NOW (owner, 2026-10-04) ─────────

  "The F alone loader should show a writing FrenzSave text."

  It could not: this surface rendered the wordmark STATICALLY and had no
  write keyframe at all, while launch.html — which only ever renders inside
  an installed app (its .fx is display:none otherwise) — had the animation.
  So a browser cold entry, the one case with no native splash in front of
  it, was the case that never showed the reveal.

  clip-path reveals the glyphs IN PLACE: no layout, no glyph repaint, one
  element for ~620ms. Not a per-character span loop, which is the "cheap
  typing demo" the brief rules out.

  🔴 Gated OUT of installed modes. There the native image already showed
  the finished word, so drawing it again would be a flicker — the same
  reasoning as the matching rule in launch.html. Keep the two in step.
*/
@media not all and (display-mode:standalone){.frenz-boot__word{-webkit-clip-path:inset(0 100% 0 0);clip-path:inset(0 100% 0 0);animation:frenz-boot-write .62s cubic-bezier(.33,.9,.42,1) .06s both}}
@keyframes frenz-boot-write{from{-webkit-clip-path:inset(0 100% 0 0);clip-path:inset(0 100% 0 0)}to{-webkit-clip-path:inset(0 -6% 0 0);clip-path:inset(0 -6% 0 0)}}
html.dark .frenz-boot__word{color:#a5b4fc}
@supports ((-webkit-background-clip:text) or (background-clip:text)){.frenz-boot__word{background:linear-gradient(100deg,#3b82f6 0%,#8b5cf6 38%,#d946ef 74%,#f472b6 100%);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent}}
@keyframes frenz-boot-shimmer{0%{transform:translateX(-130%)}100%{transform:translateX(130%)}}
@keyframes frenz-boot-selfclear{to{visibility:hidden}}
@media (prefers-reduced-motion:reduce){.frenz-boot__mark,.frenz-boot__shine,.frenz-boot__track,.frenz-boot__bar,.frenz-boot__word{animation:none}.frenz-boot__word{-webkit-clip-path:none;clip-path:none}.frenz-boot__bar{width:100%;opacity:.5}}
`;

// WHEN THE F LOADER SHOWS — owner rule, REVISED 2026-07-16:
// "i want every login to show the F loader and every cold start."
//
// This REPLACES the previous, narrower rule ("only on a first-ever visit /
// cleared site data"), which was implemented with a `frenz-booted` localStorage
// marker — once set, the loader never showed again on that browser. That marker
// is gone; it can't express "every cold start", only "the first one ever".
//
// REVISED AGAIN 2026-07-21: "show an F loader when opening on cold start but
// never on back swipe." The 3/day cap this replaces was a blunt way to stop an
// iOS back-swipe flashing the loader; the owner now wants the branded moment on
// EVERY genuine cold open and NEVER on a back-swipe/resume.
//
// The hard part: on iOS, when the OS has killed a backgrounded PWA's process
// (routine under memory pressure), a back-swipe RELAUNCHES the app as a
// brand-new document reporting nav.type === 'navigate' — byte-for-byte
// indistinguishable from a fresh launch via the Navigation Timing API alone.
// That's the whole reason the cap existed. So we add the one signal the platform
// won't give us: a "recently active" marker. On every visibilitychange→hidden
// and pagehide we stamp `frenz-last-active` in localStorage. On boot:
//
//     justSignedIn cookie          -> a login.                     SHOW (always).
//     nav.type === 'reload'        -> the user hit refresh.        instant.
//     nav.type === 'back_forward'  -> in-session back / bfcache.   instant.
//     nav.type === 'navigate', app active < COLD_GAP_MS ago
//                                  -> RESUME / back-swipe of a
//                                     recently-used app.           instant.
//     nav.type === 'navigate', no recent activity (fresh open, or
//                              away long enough to read as one)
//                                  -> a genuine cold launch.       SHOW (installed
//                                                                  PWA only).
//
// COLD_GAP_MS is the single knob (30 min): a 'navigate' within it is treated as a
// resume and stays instant, so a back-swipe seconds-to-minutes after leaving
// never flashes the loader; a 'navigate' after longer reads as a real launch and
// shows it. It's a heuristic — the only one available for a process-killed
// relaunch — deliberately biased toward the owner's "never on back swipe": it
// errs toward instant when in doubt. Tune COLD_GAP_MS if launches feel too quiet
// or resumes too loud. The old per-day counter (`frenz-boot-shows`) is gone.
//
// 2026-08-02 (revised again, owner: "the browser now shows F on every entry and
// reload … no F loader while using the browser, only when a user just signed in and
// entering the signed in page"): the cold-start F is now INSTALLED-PWA ONLY. In a
// plain browser tab NO ordinary entry or reload shows the F — only a fresh sign-in
// does, via the `frenz_just_signed_in` cookie, which force-shows regardless of nav
// type or display mode. So the cold-launch branch below is gated on `standalone`
// (display-mode: standalone / navigator.standalone). The 30-min resume gap still
// applies within the installed PWA. An earlier variant that showed the F on every
// browser 'navigate' was reverted for the same "appears on ordinary entries" reason.
//
// Why this also covers "every login" with no extra work: every sign-in path ends
// in `window.location.assign(next)` — a full document navigation, which reports
// as 'navigate'. That matters because only OAuth and magic-link actually redirect
// through /auth/callback (which sets the `frenz_just_signed_in` cookie); the
// password and email-code paths verify client-side and never touch that route,
// so a cookie-only check would have missed the most common logins entirely.
// The cookie check is kept as belt-and-braces for any login that lands without a
// document navigation, and still force-shows regardless of nav type.
//
// One suppression remains: landing on /home with no `frenz_welcomed` cookie means
// the colorful BrandSplash is about to take over immediately — dismiss instantly
// rather than flash the F first.
//
// WHY AN iOS PWA BACK-SWIPE CAN LEGITIMATELY SHOW IT (owner, 2026-07-17: "why
// does some accounts show the F loader for few seconds in the webapp not in
// browser when i swiped back ... does it mean the swiped back in the ios pwa is
// like a cold start?"). Yes — exactly that. iOS kills a backgrounded standalone
// PWA's whole process under memory pressure (the same fact that forced the old
// boot marker from sessionStorage to localStorage, and register-sw.tsx's reload
// guard before it). When the process is gone, "back" doesn't restore a live
// page: the OS RELAUNCHES the app, which is a brand-new document reporting
// 'navigate'. That relaunch is exactly what the `frenz-last-active` marker now
// disambiguates (2026-07-21): the marker is fresh (the app was in use moments
// ago), so this 'navigate' is treated as a resume and stays instant — the
// owner's "never on back swipe". In a browser the tab is still alive, so back is
// a bfcache restore / 'back_forward' and stays instant either way. Nothing to do
// with re-login — the session is untouched.
//
// DISMISSAL TIMING is what made that feel bad, and it's fixed here rather than
// by narrowing the rule. The cold path used to fade on DOMContentLoaded, which
// on a STREAMED force-dynamic page (/messages) only fires once the SERVER has
// finished rendering — seconds on a data-heavy account, which is exactly why
// "some accounts" saw it longer than others. But the app shell + each page's own
// skeleton arrive in the FIRST chunk, long before that. So the splash now hands
// off as soon as the app's own markup exists (a <main> element), with the 300ms
// minimum kept so it never strobes. The branded moment stays; the dead wait on
// the server doesn't. DOMContentLoaded remains as a fallback and the 6s failsafe
// still bounds the worst case.
//
// Dismissal is node-INDEPENDENT — the permanent fix for the long-recurring
// "stuck on the F loader" reports. Instead of hiding or removing the
// specific `#frenz-boot` node this script sees at run time, it toggles a
// class on `<html>` (`frenz-boot-out` to fade, then `frenz-boot-off` to
// hard-hide), and the CSS above hides ANY `#frenz-boot` node while that
// class is present. This is what finally closes the bug: /messages triggers
// a React hydration mismatch near this node's position in the root layout
// tree, so React discards and regenerates a BRAND-NEW `#frenz-boot` node
// client-side. Every prior approach operated on ONE node — a captured `el`
// (fixed 2026-07-14), then a re-query-by-id inside `hide()` (2026-07-15) —
// but BOTH still left the FAST already-booted reload path (`display='none';
// return`) never scheduling any hide at all, so the regenerated node stayed
// visible forever with no failsafe. A class on `<html>` can't be dodged:
// React never clears the documentElement class (next-themes only
// adds/removes the `light`/`dark` tokens), the CSS rule matches whichever
// node is live no matter how many times it's regenerated, and the hard 6s
// failsafe + the `pageshow` restore-guard both just re-add the class — so
// recovery is now guaranteed on every path, cold load / reload / back-
// gesture alike.
// NOTE for anyone editing the minified body below: the whole thing is ONE
// function scope, and `var` is function-scoped, so a new `var` here can silently
// clobber an earlier one. That is not hypothetical — adding `var d=new Date()`
// for the (since-removed) daily counter reassigned the
// `var d=document.documentElement` on the first line, so `dismiss()` called
// `d.classList.add` on a Date, threw, and left the splash STUCK on screen
// forever. Caught only by a real-browser test. Keep every new `var` name
// distinct from the ones already in scope, and re-run the boot verification
// after any edit.
/** The splash CSS without its comments (lib/perf/inline-min.ts) — the notes stay in the source. */
const CSS_SENT = minifyInline(CSS);

const JS = `(function(){var COLD_GAP_MS=1800000;var d=document.documentElement;function dismiss(instant){if(instant){d.classList.add('frenz-boot-off');return}d.classList.add('frenz-boot-out');setTimeout(function(){d.classList.add('frenz-boot-off')},440)}var mark=function(){try{localStorage.setItem('frenz-last-active',String(Date.now()))}catch(e){}};document.addEventListener('visibilitychange',function(){if(document.visibilityState==='hidden')mark()});window.addEventListener('pagehide',mark);var instant=false;var standalone=false;try{standalone=window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone===true}catch(e){}try{var justSignedIn=document.cookie.indexOf('frenz_just_signed_in=1')!==-1;if(justSignedIn){document.cookie='frenz_just_signed_in=; Max-Age=0; path=/'}var navType='navigate';try{var nav=performance.getEntriesByType('navigation')[0];if(nav&&nav.type){navType=nav.type}else if(performance.navigation){var t=performance.navigation.type;navType=t===1?'reload':(t===2?'back_forward':'navigate')}}catch(e){}var coldStart=navType==='navigate';var fromLaunch=false;try{fromLaunch=document.referrer.indexOf('/launch.html')!==-1}catch(e){}try{var fxT0=parseInt(sessionStorage.getItem('frenz-fx-t0')||'',10);sessionStorage.removeItem('frenz-fx-t0');if(fxT0&&Date.now()-fxT0<15000){d.style.setProperty('--frenz-boot-track-delay',Math.max(-450,600-(Date.now()-fxT0))+'ms')}}catch(e){}var p=location.pathname;var bootTarget=(p==='/downloads'||p==='/home');var show=false;if(standalone&&bootTarget){show=justSignedIn||fromLaunch;if(!show&&coldStart){var last=0;try{var lraw=localStorage.getItem('frenz-last-active');if(lraw)last=parseInt(lraw,10)||0}catch(e){}if(!last||Date.now()-last>COLD_GAP_MS)show=true}}if(!show){instant=true}else if(location.pathname==='/home'&&document.cookie.indexOf('frenz_welcomed=')===-1){instant=true}}catch(e){}if(instant){dismiss(true)}else{d.classList.add('frenz-boot-on');var start=Date.now();var faded=false;var fade=function(){if(faded)return;faded=true;var w=Math.max(0,300-(Date.now()-start));setTimeout(function(){dismiss(false)},w)};var shellReady=function(){return !!document.querySelector('main')};if(shellReady()){fade()}else{try{var mo=new MutationObserver(function(){if(shellReady()){mo.disconnect();fade()}});mo.observe(document.documentElement,{childList:true,subtree:true})}catch(e){}document.addEventListener('DOMContentLoaded',fade)}}setTimeout(function(){dismiss(true)},6000);window.addEventListener('pageshow',function(e){if(e.persisted)dismiss(true)})})();`;

// Must run BEFORE the <style> below is evaluated, AND before next-themes'
// own injected script (rendered later, wherever <ThemeProvider> sits) so the
// splash paints in the theme the user actually chose — not just the
// device's raw OS preference.
//
// Rendered in <head> (app/layout.tsx's ThemeBootScript), NOT in <body> with
// the splash markup — the last remaining theme-flash window (owner,
// 2026-07-16: "the theme still flashes but more little than before"). With
// this script in <body>, a STREAMED response (any force-dynamic page, e.g.
// /messages) can have its first network chunk end after </head> but before
// this script's bytes arrive — the parser yields waiting on the network,
// and the browser may paint that empty body with the DEFAULT (light)
// background before `html.dark` is ever set: a brief opposite-theme flash
// for dark users on exactly the slow loads where chunk boundaries land
// there. In <head>, the script provably executes before ANY first paint
// (there is nothing paintable yet while the head is parsing), closing the
// window for good. It only touches documentElement + localStorage, so it
// has no dependency on <body> existing.
//
// 2026-07-13 rewrite (owner: the flash "still persists", asked for a
// different pattern): the PREVIOUS version of this fix read a CACHED
// last-resolved value from `localStorage['frenz-resolved-theme']` for
// SYSTEM mode instead of live-querying `prefers-color-scheme` — but that
// alone turned out not to be enough. next-themes' OWN injected no-flash
// script (unconditional, no prop to disable it) runs immediately after this
// one and does: `var r = localStorage.getItem('theme') || 'system'; if
// (r === 'system') liveQuery()` — so whenever this app's next-themes
// storage key is empty/"system" (the default, and the common case for
// every user who's never touched the toggle), next-themes' script ALWAYS
// re-decides via a fresh live `matchMedia` call and overwrites whatever
// this script just set, before the first paint — silently undoing this fix
// for exactly the population it was meant to help.
//
// Real fix: this app's actual theme INTENT (light/dark/system) now lives in
// its OWN key, `frenz-theme-mode` (see lib/theme/theme-mode-client.ts;
// ThemeToggle reads/writes it, not next-themes' `theme`). Whenever that
// intent resolves to a concrete light/dark value — including "system",
// resolved from the cache below — this script ALSO writes that concrete
// value into next-themes' own `theme` key, so next-themes' script sees
// "dark"/"light" (never the literal string "system") and takes its
// no-live-query branch, applying the exact same class this script already
// set. A live OS change while the app is open is still applied immediately
// (matching the owner's ask), via this script's own matchMedia listener —
// checked against `frenz-theme-mode`, not next-themes' key.
//
// Self-heal addendum (owner: "the previously saved theme in local storage
// doesnt clear so it can automatically switch to the current system theme
// when opening the webapp"): a pure cache-first read can never notice the
// OS theme changed while the app was fully CLOSED (not just backgrounded) —
// there's no 'change' event to fire for a transition nothing was listening
// for. So in system mode, after painting the cache instantly, the COLD boot
// also re-checks the live `matchMedia` answer a beat later (a short
// setTimeout, not blocking the first paint) and corrects + re-saves if it
// disagrees.
//
// CRITICAL: that live re-check runs ONLY on a genuine cold boot — NEVER on
// `pageshow`/resume. This is the permanent fix for the recurring "webapp
// switches to the OPPOSITE theme every time I leave and come back" report.
// The whole reason this file is cache-first is that WKWebView reports a
// STALE (often inverted) `prefers-color-scheme` for a moment right after a
// resume. On the resume path, the frozen cache is already correct and no
// live read is needed — but the old code ran the re-check on `pageshow`
// too, so that transient stale read overwrote the correct cached value with
// its opposite AND re-saved it (poisoning the cache for next time). Because
// WebKit "self-corrects" a value it merely READ stale without firing a
// 'change' event, nothing ever undid it — so it flipped and STAYED flipped,
// every single reentry. `pageshow` now re-applies the cache with the
// re-check suppressed; a real OS change while the app is open/backgrounded
// still arrives through the `matchMedia` 'change' listener below, which
// fires only on an ACTUAL transition, never on a stale read. (The re-check
// only ever mattered for "OS changed while the app was fully CLOSED", which
// is a cold start, not a resume — so nothing is lost.)
// 2026-08-16: default mode reverted to SYSTEM (was hardcoded "light" here
// since 2026-07-16 — see the matching, unabridged note on `readInitial` in
// lib/theme/theme-mode-client.ts for why that was safe to revert: the actual
// anti-flash mechanism is `syncNextThemes()` a few lines below, which runs
// identically regardless of what the default resolves to, so "system" was
// never the cause of the original bug). `mode()` now also PERSISTS "system"
// into MODE the first time it finds the key empty — the owner asked a first-
// time visitor's choice be "saved on local storage", not merely assumed each
// load — mirroring the same write `readInitial` performs on the React side.
// 🔴 2026-10-31 (owner: "when users sign in on pwa the theme should be set to default light mode not auto"): `mode()`
// defaults to LIGHT, and a stored "system" counts only when the toggle wrote it ('frenz-theme-chosen') — the same
// rule as lib/theme/theme-mode-client.ts readInitial and app/layout.tsx defaultTheme, or the theme flashes on boot.
const THEME_JS = `(function(){var CACHE='frenz-resolved-theme';var MODE='frenz-theme-mode';var mq=window.matchMedia('(prefers-color-scheme: dark)');function dflt(){try{return(window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone===true)?'light':'system'}catch(e){return 'system'}}function mode(){try{var v=localStorage.getItem(MODE);if(v==='dark')return v;if((v==='light'||v==='system')&&localStorage.getItem('frenz-theme-chosen')==='1')return v;return dflt()}catch(e){return dflt()}}function cached(){try{return localStorage.getItem(CACHE)}catch(e){return null}}function remember(v){try{localStorage.setItem(CACHE,v)}catch(e){}}function syncNextThemes(v){try{localStorage.setItem('theme',v)}catch(e){}}function set(dark){document.documentElement.classList.toggle('dark',dark)}function resolveSystem(){var c=cached();if(c)return c;return mq.matches?'dark':'light'}function apply(v){set(v==='dark');remember(v);syncNextThemes(v)}function boot(recheck){var m=mode();if(m==='light'||m==='dark'){apply(m);return}var resolved=resolveSystem();apply(resolved);if(recheck){setTimeout(function(){if(mode()!=='system')return;var live=mq.matches?'dark':'light';if(live!==resolved)apply(live)},60)}}boot(true);function onSystemChange(){if(mode()!=='system')return;apply(mq.matches?'dark':'light')}try{if(mq.addEventListener)mq.addEventListener('change',onSystemChange);else if(mq.addListener)mq.addListener(onSystemChange)}catch(e){}window.addEventListener('pageshow',function(){boot(false)})})();(function(){try{if(/(^|;\\s*)sb-[^=]*-auth-token/.test(document.cookie))document.documentElement.classList.add('frenz-member')}catch(e){}})();`;

/** Renders THEME_JS — must live in <head> (see the comment on THEME_JS above
 *  for why <body> placement left a paint-before-script flash window on
 *  streamed responses). Rendered by app/layout.tsx inside its explicit
 *  <head>, before anything else. */
export function ThemeBootScript() {
  return <script dangerouslySetInnerHTML={{ __html: THEME_JS }} />;
}

/**
 * The splash STYLE + the dismissal DECISION script — now rendered in <head>
 * (app/layout.tsx), NOT in <body> alongside the splash markup.
 *
 * Why (owner report 2026-07-16: "/messages sits on the F loader for seconds
 * on reload / iOS back-swipe"): the `JS` script hides the splash, and it used
 * to sit in <body> immediately AFTER the `#frenz-boot` <div>. On a STREAMED
 * response — which every `force-dynamic` page is, `/messages` included — the
 * first network chunk can end right between that <div> and this <script>. The
 * browser then PAINTS the F splash and yields waiting on the network, and the
 * script that would hide it doesn't run until a later chunk arrives — which,
 * on a slow personalized page, can be seconds later (after the server's own
 * data work). That's the exact "stuck on the F loader for seconds" symptom,
 * and it's the SAME streaming-chunk-boundary bug already fixed for THEME_JS by
 * moving it to <head>.
 *
 * In <head>, the decision runs before ANY first paint (nothing is paintable
 * while the head parses). For a reload/back-gesture it adds `frenz-boot-off` to
 * <html> synchronously, so when the body's `#frenz-boot` <div> is parsed later
 * the CSS (also here in <head>) has it display:none from the very first frame —
 * the splash never becomes visible at all. The script only touches
 * `document.documentElement` + cookies, so it has no dependency on <body>
 * existing. A cold start or a login shows the splash and fades it on
 * DOMContentLoaded.
 */
export function BootHead() {
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: CSS_SENT }} />
      <script dangerouslySetInnerHTML={{ __html: JS }} />
    </>
  );
}

export function BootSplash() {
  /*
    ═══════════════════════════════════════════════════════════════════════════
     🔴 RESTORED FOR THE INSTALLED PWA ONLY (owner, 2026-09-02).
    ═══════════════════════════════════════════════════════════════════════════

    This returned `null` from 2026-08-02 — "remove the F loader entirely from
    both the pwa and browser". That is exactly the white screen now being
    reported, and the sequence is worth writing down because the fix is only
    obvious once you can see all four steps:

      1. iOS launch image        — covered by apple-touch-startup-image
      2. /launch.html            — covered, paints an F instantly (base64, no
                                   network, it is the precached start_url)
      3. location.replace() to /downloads or /home   ← THE WHITE SCREEN
      4. app shell

    Step 3 is a whole new document: TTFB, render-blocking CSS, then hydration.
    `#frenz-boot` is the only thing that ever covered it, and it had been
    rendering nothing. The loader in launch.html cannot help — it dies with its
    own document the moment the redirect commits.

    ── Why this does NOT bring the F back to the browser ────────────────────
    The dismiss script in <head> (see JS above) decides. It is gated on
    `standalone`, so in a plain browser tab it takes the `instant` branch and
    adds `frenz-boot-off` to <html> BEFORE the parser reaches this markup —
    the node is parsed already `display:none` and is never painted. The 2026-08-02
    requirement (no F in the browser, ever) is preserved by that gate, not by
    rendering nothing.

    ── 104px, matching launch.html exactly ─────────────────────────────────
    Was 152px. launch.html draws its F at 104, so the two documents now hand off
    at the same size and the mark does not visibly jump mid-boot. It is also the
    size the owner asked for — a small elegant mark, roughly TikTok's cold-launch
    logo, not a huge centred one.
  */
  /*
    ── 🔴 TWO F LOADERS WERE STACKING (owner, 2026-10-04) ────────────────────

    "It looks like there are two F loaders showing on launch. They are stacking
    on each other" — and, in the same breath, "I still don't see the loader."
    Both sentences describe ONE defect.

    There are two installed-PWA-only startup surfaces, and until now neither
    knew about the other:

      1. `public/launch.html` — the manifest start_url. Shows the 104px F mark
         AND writes the "FrenzSave" wordmark under it.
      2. this `#frenz-boot` — rendered into the app's own HTML, covering the gap
         while the real route boots. Showed the 104px F mark and NOTHING ELSE.

    Same mark, same size, same centre, one after the other. So the launch reads
    as: wordmark writes itself → document navigates → wordmark DISAPPEARS and a
    bare F takes its place. The second surface was erasing the first one's
    brand, which is why the wordmark seemed not to show at all.

    The fix is continuity, not deletion. #frenz-boot still has a job — it covers
    the window after launch.html hands off, and removing it would put a blank
    there. It now carries the SAME wordmark, in the same place, at the same
    size, so the handoff changes nothing visible: the F stays put, the word
    stays put, only the document underneath swaps.

    🔴 It does NOT replay the writing animation. launch.html already wrote it;
    re-writing it here is the "replay on every route" the brief forbids, and it
    would turn one continuous launch back into two events.
  */
  return (
    <div id="frenz-boot" aria-hidden="true">
      <div className="frenz-boot__stack">
        {/* the logo is this span's background (BOOT_CSS: html.frenz-boot-on .frenz-boot__mark) — drawn with the first frame */}
        <span className="frenz-boot__mark">
          <span className="frenz-boot__shine" />
        </span>
        <span className="frenz-boot__word">FrenzSave</span>
        <span className="frenz-boot__track"><span className="frenz-boot__bar" /></span>
      </div>
    </div>
  );
}
