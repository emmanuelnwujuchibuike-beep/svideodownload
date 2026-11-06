/* Frenz service worker — shared configuration. Single source of truth for
 * cache names/versioning/limits, loaded first via importScripts() so every
 * other module can read it. Bump VERSION whenever a cache's CONTENTS or
 * SHAPE changes incompatibly — activate() (lifecycle.js) deletes every cache
 * not in KEEP, so an old and new version's data can never coexist past one
 * activation. */
var SWX = (self.SWX = self.SWX || {});

// v18 (2026-08-30): the worker could FAIL a download it had no business
// touching (owner: "downloading post sometimes fail and show service worker is
// opaque or load failed"). routes.js matched the image strategy on URL
// EXTENSION alone, so a programmatic `fetch()` for anything ending in .jpg/.png
// was answered from IMAGE_CACHE — a cache that legitimately stores OPAQUE
// entries from `<img>` renders of those same URLs. A Cache is keyed by URL and
// not by request mode, so the download got the opaque copy, and an opaque
// response cannot answer a `cors` request: the browser replaces it with a
// network error and `fetch()` rejects ("Failed to fetch" / Safari's "Load
// failed"). Fixed in three places (routing, `canServe`, and a
// staleWhileRevalidate that resolved to `undefined` on a failed fetch).
// The bump is load-bearing twice over: it ships the code to devices that
// already have v17, and the new cache names ABANDON the v17 buckets holding
// the opaque entries that trigger it.
//
// v17 (2026-08-24): push.js honours a `force` flag so the notification smoke
// test (/api/cron/notification-test) displays even with the app open. Without
// the bump, every already-installed device keeps the v16 push handler and the
// test stays invisible on exactly the devices being tested — which is how this
// was found: the server reported 201 from Apple for every endpoint while the
// phone showed nothing.
//
// v16 (2026-08-23): routes.js now bails out of the worker entirely for
// `/downloads/` and `.apk`/`.aab`/`.zip`. A `<a href download>` click is issued
// as `mode: "navigate"`, so the Android APK was being answered by the generic
// navigation branch's `networkFirst(..., { offlineFallback })` — the browser
// never got the untouched binary response it needs to start a download, and the
// symptom was a tap that did nothing at all. A ROUTING change only, but the
// bump is what makes an installed worker replace itself: without it every
// device that already has v15 keeps running the code with the bug, which is
// every device reporting it.
//
// v20 (2026-09-07): networkFirst no longer falls back to the CACHE on a
// TIMEOUT — only on a genuine network failure (owner: the landing rendering
// with no CSS on first open, fixed by a refresh). A 20s first byte is
// reachable on mobile data, and the cached document it served was from an
// earlier DEPLOY, so its hashed asset URLs 404 and the page paints unstyled.
// Behaviour change in an already-installed worker, so it needs a bump to
// activate at all — the v14 note below is the same situation.
//
// v31 (2026-10-27): /landing/*.js — the static landing page's versioned scripts — are served cache-first like /_next/static.
// v25 (2026-10-04): `/launch.html` again — the written reveal is now SUPPRESSED
// in installed display modes, because the iOS native launch images it hands over
// from carry the finished wordmark as of this deploy (scripts/gen-splash.mjs).
// Without the bump an installed PWA keeps the cache-first v24 copy and the word
// would vanish and redraw over the native image it is supposed to match — the
// exact flicker the change exists to remove. The splash PNGs themselves are NOT
// in PRECACHE_DOCUMENTS (iOS reads them natively, outside the worker), so they
// need no bump of their own; this one is for the document.
//
// v24 (2026-10-04): `/launch.html` replaced the static "Frenz" caption with the
// animated italic "FrenzSave" brand-gradient wordmark. `/launch.html` is in
// PRECACHE_DOCUMENTS and served CACHE-FIRST, so an installed PWA keeps serving
// the copy it already has until this number changes — which is exactly what
// happened: the owner deployed the new wordmark, confirmed it live on the
// origin, and still saw the old screen on their phone. Same situation as the
// v15 and v19 notes below, which were both bumps for this same file.
//
// v19 (2026-09-03): `/launch.html` now defers its hand-off past the first paint
// (owner: "the pwa still shows white for long before showing the F loader"). Its
// inline script ran in the same task as the parse, so location.replace() fired
// before the browser had painted a single frame — the loader that exists to cover
// the cold-boot gap was never on screen for it. Same reasoning as v15: the
// CONTENTS of a precached document changed, so without a new bucket every
// installed PWA keeps booting the old copy and the fix reaches nobody who
// already has the app.
//
// v15 (2026-08-23): `/launch.html` gained the twelve `apple-touch-startup-image`
// links that stop iOS painting its own plain-white splash before the loader
// (owner: "it still shows white on cold load entry in the pwa"). The document is
// PRECACHED into PAGE_CACHE and served cache-first, so without a bump every
// installed PWA would keep booting the old, tag-less copy from a v14 bucket and
// the fix would reach nobody who already has the app — precisely the people
// reporting it. The CONTENTS of a precached document changed, so the bucket
// must be new.
//
// v14 (2026-08-11): the cold-entry redirect for the stale `/home` start_url
// (routes.js). The cache contents are unchanged, but the bump is what makes an
// installed worker update at all — a routing change that never activates is a
// change that never shipped.
//
// v13 (2026-08-11): PRECACHE_URLS gained /launch + the splash logo — the cache
// CONTENTS changed, so the bucket must be new or an installed client keeps a v12
// cache that has neither.
//
// v21 (2026-09-13): strategies.js now revalidates a navigation whose document
// came from the browser's HTTP cache (Cloudflare's 7200 s rewrite) — the
// "colourless blank page on cold start" after a deploy. A submodule change
// ships to nobody installed without a bump.
//
// v22 (2026-09-13): push.js always shows a notification — the "in the app"
// suppression was swallowing pushes on a locked iPhone and getting the
// subscription revoked as silent pushes. A submodule change; must bump.
//
// v23 (2026-09-13): strategies.js/routes.js revalidate a client-side
// navigation's RSC payload the way v21 revalidates a document — the "A new
// version is ready" screen that stuck for two hours after a deploy. A
// submodule change; must bump.
// v30 (2026-10-14): HISTORY_THUMB_CACHE — history thumbnails are answered from
// their own device cache first (routes.js), so they stop reloading every visit.
// v26 (2026-10-10): avatars get their own cache-first AVATAR_CACHE (routes.js)
// — the 80-entry IMAGE_CACHE was evicting them behind feed thumbnails, so the
// chat avatars re-fetched (~1 s each from storage) on every entry. Must bump.
// v27 (2026-10-10): avatars are the Supabase RENDER at their drawn size
// (lib/media/avatar-url.ts), requested with CORS; routes.js now matches render
// URLs too. AVATAR_CACHE no longer carries VERSION: an avatar URL is versioned
// itself, so its cache never goes stale, and naming it after the SW version
// threw every face away on each deploy (iPhone: "nothing changed"). Must bump.
// v28 (2026-10-12): push.js badge is /badge-96.png — a white F on transparent. Android
// draws the status-bar badge as a one-colour SILHOUETTE, so the full-colour square icon
// was a plain white square. A submodule change; must bump.
// v29 (2026-10-12): push.js closes a credits-earned notification at once while the app is
// open and focused (still shown first — iOS revokes silent pushes). Must bump.
// v32 (2026-11-06): third-party thumbnails (TikTok, Instagram... signed CDN links) are no longer cached: an opaque
// response cannot say it FAILED, so one refused thumbnail was stored and served again as a broken "?" picture in the
// installed app only (owner: multi-link thumbnails blank "on pwa only"). The bump drops the old image cache, and with
// it every broken entry already stored on a phone.
SWX.VERSION = "v32";
/** Image hosts whose responses are ours to cache: the site, our media domain, Supabase storage, Cloudflare Stream. */
SWX.OWN_IMAGE_HOSTS = ["frenzsave.com", "supabase.co", "cloudflarestream.com", "r2.dev"];
SWX.isOwnImageHost = function isOwnImageHost(url) {
  if (url.origin === self.location.origin) return true;
  return SWX.OWN_IMAGE_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith("." + h));
};
SWX.STATIC_CACHE = `frenz-static-${SWX.VERSION}`;
SWX.IMAGE_CACHE = `frenz-img-${SWX.VERSION}`;
SWX.PAGE_CACHE = `frenz-pages-${SWX.VERSION}`;
SWX.API_CACHE = `frenz-api-${SWX.VERSION}`;
SWX.AVATAR_CACHE = "frenz-avatar-stable-1";
/*
  History thumbnails, kept on the device (owner, 2026-10-14: "medias should be
  save in local storage so it doesn't load each time"). The page writes this
  cache (features/history/thumb-keep.ts) once a tile loads; the image route
  answers from it first. Not versioned, so a deploy doesn't wipe it; the
  `frenz-img-` prefix means sign-out (lib/auth/sign-out.ts) still deletes it,
  so what one account downloaded never shows for the next. Apart from
  IMAGE_CACHE because feed thumbnails filled those 80 slots and pushed every
  history thumbnail out.
*/
SWX.HISTORY_THUMB_CACHE = "frenz-img-history-1";
SWX.KEEP = [SWX.STATIC_CACHE, SWX.IMAGE_CACHE, SWX.PAGE_CACHE, SWX.API_CACHE, SWX.AVATAR_CACHE, SWX.HISTORY_THUMB_CACHE];

// Every runtime cache that can grow unboundedly gets trimmed (oldest-
// inserted-first) after each write. Fixes the PAGE_CACHE gap found in the
// PWA audit — only IMAGE_CACHE was ever capped before this.
SWX.LIMITS = {
  [SWX.IMAGE_CACHE]: 80,
  [SWX.PAGE_CACHE]: 60,
  [SWX.API_CACHE]: 40,
  [SWX.AVATAR_CACHE]: 400, // ~3 KB each as renders — 400 faces is ~1.2 MB
};

// Small, build-STABLE public assets only. Anything under /_next/static/ has
// a content hash in its filename that only exists after `next build`, so it
// can't be listed here by hand — those warm into STATIC_CACHE on first use
// via the cache-first route instead (see routes.js). A true precache
// manifest (à la Workbox) would need a postbuild step reading Next's build
// manifest; deliberately not added yet (adds real build-pipeline coupling
// for a marginal win over warm-on-first-visit) — this list covers what's
// safely precacheable without one.
//
// Precached into IMAGE_CACHE (not STATIC_CACHE) — routes.js's fetch router
// matches these by extension into the image strategy at runtime, so
// precaching them anywhere else would mean the warm copy is never actually
// read back. `/manifest.webmanifest` is deliberately NOT precached: it isn't
// a hashed/immutable asset (app/manifest.ts can change independent of a SW
// VERSION bump) and routes.js intentionally sends it straight to network for
// that reason — precaching it would've been dead weight either way.
// 🔴 The splash logo is precached deliberately (2026-08-11) — the cold-entry
// loader inlines it as a data URI, but the boot splash and the app both use the
// same file, so a warm copy pays for itself immediately.
//
// The cold-entry document itself is in PRECACHE_DOCUMENTS below. It is the ONE
// screen that has to paint before the
// origin answers — on the live site the first byte of any real app route is
// 0.66–2.3s away. Precached, the cold-entry loader is served from disk in ~0ms
// on every launch after the first, so the branded screen is up instantly and the
// real page loads behind it.
//
// It is SAFE to precache in this shared, URL-keyed bucket for the one reason
// that matters: `/launch` is `force-static` and contains NO user data. That is
// the same test `/` had to pass for PAGE_CACHE_ALLOWLIST_EXACT below, and it is
// the reason no personalized route may ever join this list.
SWX.PRECACHE_URLS = [
  "/brand/frenz-logo-splash.png",
  // the launch lockup's one picture (2026-11-05) — the boot screen draws it with the first frame, offline too
  "/brand/wordmark.png",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
];

// 🔴 DOCUMENTS precache separately, into PAGE_CACHE.
//
// The list above is written into IMAGE_CACHE because that is where routes.js
// looks images up. `/launch` is a NAVIGATION and routes.js reads navigations
// from PAGE_CACHE — precaching it alongside the images would have put it in a
// cache nothing ever reads for it, which is precisely the no-op the note above
// warns about. Two lists, each named for the cache it lands in, so the pairing
// cannot silently come apart again.
SWX.PRECACHE_DOCUMENTS = ["/launch.html"];

// Explicit allowlist for SW-level API response caching (stale-while-
// revalidate, routes.js). Intentionally EMPTY today: every current /api/*
// route is either personalized/auth-scoped, or already has its own correct
// HTTP-cache story via lib/api/edge-cache.ts (s-maxage/stale-while-
// revalidate headers the browser's own HTTP cache already honors without
// any help from the service worker). The Cache API storage here is shared
// across the WHOLE origin, not partitioned per signed-in user — caching a
// response by URL alone without confirming it's genuinely public and
// unauthenticated risks serving one account's data to the next person on a
// shared/public device. Add a pathname here only once a route is confirmed
// anonymous-safe by construction.
SWX.API_CACHE_ALLOWLIST = [];

// Explicit allowlist for PAGE_CACHE (navigation HTML), same reasoning and
// same "empty/allowlist, never blocklist" discipline as API_CACHE_ALLOWLIST
// above — found missing 2026-07-12 while chasing a "messages page stuck
// loading, webapp-only" report. routes.js used to page-cache EVERY
// same-origin navigation indiscriminately, including `(app)`'s personalized
// pages (/messages, /home, /account, ...). On a slow/flaky connection —
// exactly the profile a mobile installed PWA sees far more than a desktop
// browser tab — networkFirst's 10s timeout falls back to whatever's cached
// for that exact URL: a STALE snapshot of someone's own inbox/thread (best
// case) or, on a shared/public device with a second account signed in since,
// literally the wrong person's messages (worst case). Only genuinely public,
// unpersonalized marketing/static pages belong here.
// The [downloader] SEO pages (/tiktok-hd-downloader etc, config/seoPages.ts)
// are ALSO genuinely public/static, but they're single dynamic root
// segments with no shared prefix to match cheaply here — left out (safe:
// they simply don't get the cache-speed benefit, same as any other
// non-allowlisted URL) rather than guessing at path patterns.
SWX.PAGE_CACHE_ALLOWLIST_PREFIXES = ["/blog", "/contact", "/developers", "/dmca", "/privacy", "/terms", "/pricing"];
// "/" IS allowlisted as of 2026-07-17. It previously was not, for a reason that
// no longer holds: app/page.tsx used to call cookies()/getUser() and redirect a
// SIGNED-IN visitor to /home, so "/" wasn't purely public by construction and
// could in principle put personalized HTML in this shared, URL-keyed bucket.
//
// That redirect now runs in middleware.ts, and app/page.tsx touches NO dynamic
// API at all — "/" is statically prerendered and byte-identical for every
// visitor (see docs/FEATURE_21_LANDING.md §4 and the comment in app/page.tsx).
// A signed-in visitor never reaches it; the edge redirects them first. So the
// hazard this exclusion guarded against is now structurally impossible, and the
// installed PWA gets the marketing page from cache the moment the network is
// slow or flaky instead of hanging on networkFirst's 10s timeout and dropping
// to the offline page — the owner's "the landing page doesn't refresh like a
// native app on the webapp".
//
// If "/" ever regains a server-side auth read, this MUST be reverted with it.
// `/launch` joins for the same reason: static, no user data, and it is the
// screen a cold launch must never wait on the network for.
SWX.PAGE_CACHE_ALLOWLIST_EXACT = ["/", "/launch.html"];

// Instant return (owner, 2026-11-01: "instant landing after a user has opened the landing in the last 1hr"): these
// pages are the same for every visitor, so a copy the worker stored less than INSTANT_MAX_AGE_MS ago is shown at once
// and refreshed in the background (strategies.js instantDocument). Never a member page, never an address with a query.
SWX.INSTANT_PATHS = ["/", "/history"];
SWX.INSTANT_MAX_AGE_MS = 60 * 60 * 1000;

// Dev-only diagnostics. sw.js is a static file (no bundler env-var inlining
// like the rest of the app gets), so this checks the actual hostname at
// runtime instead of process.env.
SWX.DEBUG = self.location.hostname === "localhost" || self.location.hostname === "127.0.0.1";
