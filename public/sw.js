/* Frenz service worker v32 — entry point only. Each concern lives in its own
 * module under /sw/, loaded via importScripts() (classic-worker-compatible
 * across every browser this app targets, incl. Safari, which doesn't fully
 * support `{ type: "module" }` service workers) and wired together through
 * the shared `self.SWX` namespace:
 *
 * IMPORTANT: the browser's SW update check byte-diffs THIS file (the one
 * passed to `.register()`) — it does NOT separately diff the /sw/*.js files
 * pulled in via importScripts() below. Editing only a submodule (e.g.
 * strategies.js) without touching this file's own bytes means some browsers
 * may never notice a real update happened. Whenever you change any /sw/*.js
 * file, bump BOTH the version number in this comment AND SWX.VERSION in
 * config.js, so this entry file's bytes always change too.
 *
 * rev 2026-12-11 (v31 kept, same reason): launch.html (precached) asks the worker to start the member's page while the
 * wordmark assembles; strategies.js launchPrefetch holds it for that one navigation (routes.js). No cache renamed.
 *
 * rev 2026-12-04 (v31 kept, same reason): launch.html (precached) plays the wordmark assembly for a member too and hands
 * off once it is whole — the app's cover no longer plays it ("it could use the time the first brand loader takes").
 * rev 2026-12-03 (v31 kept, same reason): launch.html (precached) shows the finished wordmark while a member's launch
 * is held, instead of the empty opening frame that showed white on a slow network.
 * rev 2026-12-01 (v31 kept, same reason): "Frenz is offline" right after using the app. strategies.js retries a
 * navigation that fails at once for ~6.5 s (0.4/1/2/3 s) while online, not once after 0.4 s (the radio waking on
 * resume); the offline page retries the moment the app comes back to the screen and has a Try again button.
 * rev 2026-10-28 (v31 kept on purpose): strategies.js + lifecycle.js gained the app-shell CSS warm-up for the PWA
 * launch. Behaviour is only added, so the caches keep their names — a VERSION bump would rename STATIC_CACHE and throw
 * away every device's cached stylesheet, causing the very white launch this fixes. This line changes this file's bytes,
 * which is what makes installed workers update.
 *
 * rev 2026-10-31 (v31 kept, same reason): lifecycle.js answers "warm" on the port /launch.html sends, so the launch
 * screen stays up until the app's stylesheet is cached instead of leaving the app blank while it downloads.
 *
 * rev 2026-11-01 (v31 kept, same reason): /launch.html changed (logo + wordmark first, the loader under it after, and
 * versioned ?v= launch images). A new worker's install re-fetches it into PAGE_CACHE (lifecycle.js, cache: no-store),
 * so installed apps get it on the update this line triggers — without renaming any cache.
 *
 * rev 2026-11-01 b (v31 kept, same reason): strategies.js never answers a navigation with an RSC payload
 * (text/x-component — the raw `1:"$Sreact.fragment"` page the owner saw), re-fetching the document instead, and never
 * writes or serves one from the page cache. Behaviour only added; no cache renamed.
 *
 * rev 2026-11-29 (v31 kept, same reason): a member's /launch.html holds the assembly's opening frame and the app's
 * cover plays the whole word (the word froze half-built through the hand-off). Launch document only — no cache renamed.
 *
 * rev 2026-11-27 (v31 kept, same reason): /launch.html assembles its wordmark from tiles, F → e (the owner's screen
 * recording). Launch document only — no cache renamed.
 *
 * rev 2026-11-05 c (v31 kept, same reason): /launch.html waits at most 0.9 s for the stylesheet (was 2.5 s).
 *
 * rev 2026-11-05 b (v31 kept, same reason): /launch.html centres its wordmark on the SCREEN's height on iPhone (it sat
 * 29 pt high and bounced at the hand-off). Launch document only — no cache renamed.
 *
 * rev 2026-11-05 (v31 kept, same reason): the launch lockup is one wordmark picture (/brand/wordmark.png, now precached)
 * with the loader inside it; /launch.html changed. Precache list and launch document only — no cache renamed.
 *
 * rev 2026-11-01 c (v31 kept, same reason): instant return — a navigation to / or /history within an hour of the
 * worker's last copy is answered from that copy and refreshed in the background (strategies.js instantDocument).
 *
 *   config.js          cache names, versioning, limits, allowlists
 *   log.js              dev-only diagnostics
 *   cache-utils.js       trim / quota-safe write / cacheable-response checks
 *   strategies.js        cache-first / stale-while-revalidate / network-first
 *   lifecycle.js         install / activate / SKIP_WAITING promotion
 *   routes.js            the fetch router — which strategy for which request
 *   push.js              Web Push receive + notification click
 *   background-sync.js   offline-queue replay via the Background Sync API
 *
 * See docs/ARCHITECTURE.md-style module boundaries applied to the SW: each
 * file above only reads what an earlier one exported onto SWX, never the
 * reverse — config/log/cache-utils have no dependencies, strategies depends
 * on cache-utils, routes depends on strategies, lifecycle/push/background-
 * sync are leaves.
 */
importScripts(
  "/sw/config.js",
  "/sw/log.js",
  "/sw/cache-utils.js",
  "/sw/strategies.js",
  "/sw/lifecycle.js",
  "/sw/routes.js",
  "/sw/push.js",
  "/sw/background-sync.js",
);

/*
  ── Monetag PUSH disabled — the app owns the push subscription (owner, 2026-07-27)
  Monetag's push service-worker (imported here previously) subscribes the browser
  to MONETAG's push server. A service-worker registration allows exactly ONE push
  subscription, so Monetag's subscribe() REPLACED the app's own VAPID subscription:
  the app's likes/comments/messages/broadcast pushes then landed on a stale
  endpoint and never arrived, while Monetag kept sending ad pushes independent of
  the in-app ad toggle (owner: "i turned off the ad but still get the push, and no
  interaction/message push comes"). The two cannot coexist on one SW — a hard
  web-platform limit — so the owner chose to keep the platform's OWN push and drop
  Monetag PUSH. Every OTHER Monetag format (Multitag, in-page push widget, vignette,
  popunder) is an in-page <script> tag emitted by MonetagScript and is unaffected.

  The `importScripts('https://5gvci.com/.../service-worker.min.js')` line that
  loaded Monetag's push code is intentionally REMOVED. The verification strings are
  kept as inert globals (they do nothing without the script) so Monetag's file-
  ownership crawler check on /sw.js still matches. To re-enable Monetag push, restore
  the guarded importScripts call below — but it WILL take the app's own push down again.
*/
// 2026-12-11 (owner chose "B"): Monetag push now runs in ITS OWN worker, public/monetag/sw.js (the tag's sw= option) — still never here.
self.options = { "domain": "5gvci.com", "zoneId": 11391266 };
self.lary = "";
// importScripts('https://5gvci.com/act/files/service-worker.min.js?r=sw'); // DISABLED — hijacks the app's push subscription (see above)
