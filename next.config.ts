import { execFileSync } from "node:child_process";

import { scanMigrations, scanRoutes } from "./lib/content/sync/scan";
import type { NextConfig } from "next";

import { writeEntryContent } from "./lib/perf/css-entry";
import { EDGE_CACHE_HEADER, EDGE_CACHE_MISSING, EDGE_CACHED_SOURCES } from "./lib/perf/edge-cache";
import { BLOG_REDIRECTS } from "./lib/seo/blog";
import { REMOVED_SEO_PAGES } from "./lib/seo/removed-seo-pages";

// the landing stylesheet's input, refreshed before anything compiles (lib/perf/css-entry.ts) — never fatal
try {
  writeEntryContent(process.cwd());
} catch {
  /* tailwind.entry.config.ts writes it again itself */
}

/*
  The fast pages' first-paint CSS (lib/perf/critical-css.ts), regenerated before anything compiles on every
  `next build` — locally and on Vercel (vercel.json runs `next build` itself). Once per build: the build workers load
  this config again and inherit the flag. Fatal on purpose: a page painting from stale CSS must never ship quietly.
*/
if (process.argv.includes("build") && !process.env.FRENZ_CRITICAL_CSS_DONE) {
  process.env.FRENZ_CRITICAL_CSS_DONE = "1";
  execFileSync(process.execPath, ["scripts/critical-css.mjs"], { stdio: "inherit" });
}

// A per-deploy build stamp, baked into BOTH the client bundle and the server at
// build time. The client compares its own stamp against /api/app-version and
// reloads itself when they differ — this is what keeps an installed PWA (whose
// resumed page can outlive many deploys without ever re-navigating) current
// without the user deleting and re-adding it to their home screen.
const appBuild = (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 12) || `dev-${Date.now()}`;

/**
 * Content-Security-Policy — REPORT-ONLY (docs/SECURITY.md "known follow-up").
 * Deliberately not enforcing yet: the ad system (features/monetization/inject.ts)
 * executes admin-configured third-party script markup (Adsterra/PropellerAds)
 * whose exact origins aren't knowable at build time, and the downloader itself
 * embeds thumbnails from whatever CDN yt-dlp resolves (images.remotePatterns
 * already allows any https host for the same reason) — enforcing blindly could
 * silently break ads or thumbnails. Report-only can never block a request; it
 * only surfaces violations (via report-uri, logged at /api/csp-report) so real
 * production origins can be observed before anything is tightened to `enforce`.
 * img/media/connect stay intentionally broad (https:) for that reason; the
 * directives that are cheap to lock down now (object-src, base-uri, frame-src,
 * frame-ancestors, form-action) already are.
 */
/**
 * Sites allowed to show the home page (and only the home page) inside a frame.
 * Owner, 2026-12-11: "open frenzsave site for embedding" — for the live preview
 * on the owner's portfolio case study. Every other route keeps
 * `frame-ancestors 'self'`, so sign-in, wallet and payment pages can never be
 * framed (clickjacking). Add an origin here only for a site the owner controls.
 */
export const HOME_EMBED_ORIGINS: readonly string[] = [
  "https://www.emmanuelstudio.dev",
  "https://emmanuelstudio.dev",
  "https://emmanuelstudio-one.vercel.app",
];

export function buildCsp(mode: "enforce" | "report", extraFrameAncestors: readonly string[] = []): string {
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseHost = supabase ? new URL(supabase).host : null;
  const r2 = process.env.R2_PUBLIC_BASE_URL;
  const streamCode = process.env.NEXT_PUBLIC_CF_STREAM_CUSTOMER_CODE;

  const connect = ["'self'", "https:", "wss:"];
  // 2026-11-06: Cloudflare Turnstile (features/auth/turnstile.tsx) is a script plus an iframe from this one host
  const turnstile = "https://challenges.cloudflare.com";
  const frame = ["'self'", "https://iframe.cloudflarestream.com", turnstile];
  if (supabaseHost) connect.push(`wss://${supabaseHost}`);
  if (r2) connect.push(r2);
  if (streamCode) frame.push(`https://customer-${streamCode}.cloudflarestream.com`);

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "base-uri": ["'self'"],
    "object-src": ["'none'"],
    "frame-ancestors": ["'self'", ...extraFrameAncestors],
    // Inline boot/theme scripts + JSON-LD use dangerouslySetInnerHTML, not nonces yet.
    "script-src": ["'self'", "'unsafe-inline'", turnstile],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "https:", "data:", "blob:"],
    "media-src": ["'self'", "https:", "blob:"],
    "connect-src": connect,
    "frame-src": frame,
    "form-action": ["'self'"],
    // ── Ad-revenue-critical. Every directive here exists because it OTHERWISE
    //    FALLS BACK to `default-src 'self'` and silently breaks ad formats.
    //    (Owner, 2026-07-16: "make sure the ads revenue and anything related
    //    from ads is not blocked — cross check twice." Doing exactly that
    //    turned up two real breakages in the first enforcing policy.)
    //
    // font-src: NOT previously specified → fell back to `default-src 'self'`,
    // which blocks any webfont an injected social-bar/native ad pulls from a
    // CDN. (The app's OWN fonts are safe either way — next/font/google
    // self-hosts them under /_next — so nothing local ever surfaced this.)
    "font-src": ["'self'", "https:", "data:"],
    // worker-src: falls back to child-src → default-src, which would block
    // `blob:` workers. Nothing ships one TODAY (no `new Worker` in the repo),
    // but the batch-ZIP work is planned to, and a future silent break here
    // would be near-impossible to trace back to this file.
    "worker-src": ["'self'", "blob:"],
    // child-src: legacy fallback some engines still consult for nested
    // browsing contexts. Mirrors frame-src so an old engine can't be the one
    // thing that blocks an ad frame.
    "child-src": ["'self'", "https:", "blob:"],
  };

  if (mode === "enforce") {
    // ── Why this policy is ENFORCED but script-src stays permissive ──
    //
    // Until 2026-07-16 this app shipped CSP as report-only ONLY, which blocks
    // nothing — it just logs. That left the session cookie (JS-readable by
    // design; see lib/supabase/cookie-options.ts) with no CSP backstop at all,
    // and XSS is the one thing that makes a JS-readable cookie worse than an
    // httpOnly one. So an enforcing policy now ships alongside.
    //
    // `script-src` must tolerate third-party script this repo cannot enumerate:
    // features/monetization/inject.ts executes admin-configured ad markup
    // (Adsterra/PropellerAds) whose origins aren't knowable at build time, and
    // those scripts commonly eval(). Enforcing the strict list verbatim would
    // silently kill ad revenue — the exact reason the whole policy was parked
    // in report-only. Widening script-src here is an HONEST trade: it admits
    // script-src currently buys ~nothing, in exchange for actually enforcing
    // the directives that DO defend credentials today.
    //
    // What enforcement genuinely buys, even so:
    //   form-action 'self'   — injected <form> can't POST a password/OTP to an
    //                          attacker's origin. Directly on-point for
    //                          credential theft, and NOT covered by anything else.
    //   base-uri 'self'      — blocks <base href="//evil"> hijacking every
    //                          relative script/form URL on the page at once.
    //   object-src 'none'    — kills plugin/embed injection outright.
    //   frame-ancestors      — clickjacking (defence-in-depth with X-Frame-Options).
    //   default-src 'self'   — unexpected fetch/worker destinations.
    //
    // Locking script-src properly needs a nonce + 'strict-dynamic' (the ad
    // loader becomes a nonced script and its children inherit trust). That's a
    // real project with real revenue risk, so it is NOT bundled into this pass —
    // the strict list ships as report-only below to gather the evidence first.
    directives["script-src"] = ["'self'", "'unsafe-inline'", "'unsafe-eval'", "https:"];

    // ── THE ad-revenue bug in the first enforcing policy (caught 2026-07-16
    //    by the owner asking to cross-check twice; it would have shipped) ──
    //
    // `frame-src` was left at `'self' https://iframe.cloudflarestream.com` —
    // the value written for the video player, back when this policy could not
    // block anything because it was report-only. Enforced, it breaks ads:
    //
    //   features/monetization/ad-slot.tsx renders every "display" network
    //   banner inside an isolated `<iframe srcdoc>`. A srcdoc frame INHERITS
    //   its parent's CSP — so this exact policy applies INSIDE the ad frame.
    //   Ad networks then nest a further iframe to render the creative, and
    //   that nested frame's origin (adsterra/propellerads/their CDNs) is not
    //   in the allowlist → blocked → the banner renders empty and earns
    //   nothing, with no error the owner would ever see.
    //
    // Widened to `https:` so any network's frame loads. Cloudflare Stream stays
    // covered by the same `https:`. `blob:` is kept for locally-generated
    // preview frames. `frame-ancestors 'self'` is UNCHANGED and unaffected —
    // that governs who may frame US (clickjacking), not who we may frame, so
    // this costs nothing on that axis.
    directives["frame-src"] = ["'self'", "https:", "blob:"];

    // Third ad breakage found on the same cross-check: `style-src` had no
    // `https:`, so an ad injecting `<link rel="stylesheet" href="https://…">`
    // (Adsterra's Social Bar does exactly this) would have had its stylesheet
    // blocked — the format then renders unstyled or not at all. Costs little
    // to allow: a stylesheet is not an XSS execution vector the way script is,
    // and `'unsafe-inline'` is already present regardless.
    directives["style-src"] = ["'self'", "'unsafe-inline'", "https:"];
  }

  const policy = Object.entries(directives)
    .map(([key, values]) => `${key} ${values.join(" ")}`)
    .join("; ");
  return `${policy}; report-uri /api/csp-report`;
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  /*
    ═══════════════════════════════════════════════════════════════════════════
     🔴 LINT `features` AND `server`. THEY WERE NOT LINTED AT ALL.
    ═══════════════════════════════════════════════════════════════════════════

    Next lints a FIXED default set of directories during a build — app, pages,
    components, lib, src — and nothing else. This codebase keeps most of its
    code in `features/` and `server/`, so the majority of it was never linted
    by anything: not locally, not on Vercel. Builds were green because the
    linter was never pointed at the files.

    That is not theoretical. A React #310 took the landing page down in
    production — a hook placed after an early return in
    features/monetization/hilltop-slot.tsx. `react-hooks/rules-of-hooks` catches
    that exact mistake, was installed and working the whole time, and never ran
    on the file. Verified by planting the same violation in features/ and
    watching a full `next build` pass it.

    Eleven real errors were sitting in these directories when this was turned
    on, including a hook-rule report. They are fixed; this is what stops the
    next eleven.

    ⚠️ Adding a directory here can FAIL A BUILD that used to pass, which is the
    entire point — but it means a new lint error blocks a deploy. Fix the error;
    do not delete the directory from this list.
  */
  eslint: {
    dirs: ["app", "components", "lib", "features", "server", "config", "types"],
  },
  poweredByHeader: false,
  /*
    A self-contained server bundle for the Docker runtime image (the download
    WORKER — see Dockerfile + fly.toml, which copy `.next/standalone`).

    Skipped on Vercel, and that is the point. Vercel's Next builder produces its
    own serverless bundles and NEVER reads `.next/standalone`, so building it
    there was pure waste: the step traces the dependency graph and copies the
    server bundle plus a pruned node_modules on every single deploy. Build CPU is
    the largest line on this project's Vercel bill by a wide margin, so removing
    work that nothing consumes is the cheapest possible saving — it changes no
    runtime behaviour at all.

    `VERCEL` is set by Vercel in every build environment. Docker, Fly and local
    builds don't set it and still get the standalone output unchanged.
  */
  output: process.env.VERCEL ? undefined : "standalone",
  // GramJS (Telegram MTProto client) is only ever loaded at runtime on the WORKER
  // (via a dynamic import in server/services/telegram-mtproto.ts) for private/Story
  // downloads. It uses native optional deps + dynamic requires that webpack can't
  // bundle, so keep it external — required from node_modules at runtime instead.
  serverExternalPackages: ["telegram"],
  /*
    🔴 /admin/content READ THE REPO AT REQUEST TIME, AND ON VERCEL IT COULDN'T.

    The Sync Engine detects drift by comparing the content registry against the
    real app: it walks `app/` for route files and lists `supabase/migrations`.
    Locally that is the source tree and everything resolves. In a Vercel
    serverless bundle only TRACED files exist, source `app/` is not among them,
    every readdirSync threw, and the snapshot came back empty — so detectors
    written `!exists(route)` answered "missing" for every module on the site.
    The page reported 23 "factual-break" findings and "Publish blocked — the
    site currently states something untrue", which was the only untrue thing on
    screen. The genuine answer, asserted in lib/content/sync/sync.test.ts
    against the real tree, is zero factual-breaks.

    Fixed by taking the inventory HERE, at build time, where the source tree
    always exists — rather than hoping it survives into the runtime bundle.
    `outputFileTracingIncludes` was tried first and traced nothing; a config
    that silently stops matching would put the 23 phantoms straight back.

    Only names are inlined (~7 kB of strings, server-side only), never file
    contents. `scanRoutes`/`scanMigrations` are imported from the module that
    owns them so this cannot drift from what the detectors expect.
  */
  env: {
    NEXT_PUBLIC_APP_BUILD: appBuild,
    FRENZ_REPO_ROUTES: JSON.stringify(scanRoutes(process.cwd())),
    FRENZ_REPO_MIGRATIONS: JSON.stringify(scanMigrations(process.cwd())),
  },
  // Keep barrel-heavy libraries from pulling their entire surface into a route
  // bundle: importing one icon should ship one icon. Central to the platform's
  // "more modules must not bloat existing routes" guarantee (docs/ARCHITECTURE.md).
  // Restore scroll position on back/forward for a native-feeling history stack.
  experimental: {
    /*
      🔴 THE RAILWAY WORKER DIED OF MEMORY AT START (2026-12-13, measured): `next start` loads EVERY route of this app
      into memory right after "Ready" (Next 15's default), 134 MB to over 1 GB in 40 s with no traffic, so a 512 MB
      container ran out of heap and crash-looped while every download said "fail to fetch". Off, the worker sits at
      ~110 MB and loads only the routes it is asked for (metadata, download, health). Vercel never runs `next start`.
    */
    preloadEntriesOnStart: false,
    optimizePackageImports: ["lucide-react", "react-icons", "framer-motion"],
    // Client Router Cache: Next 15 defaults dynamic pages to staleTime 0, so every
    // in-app navigation refetches from the server and flashes a loading skeleton.
    // Owner spec: Home (and every other visited route) should load ONCE per
    // session and be instant on every subsequent navigation back to it, no
    // matter how long the visitor was away — 6 hours safely covers any realistic
    // single session. Staying fresh over that long a window is NOT this cache's
    // job — that's what SmartFeed's own realtime subscription + quiet
    // mount/visibility-triggered revalidation (features/feed/smart-feed.tsx)
    // exists for, so navigation can stay unconditionally instant while content
    // still catches up invisibly. Tune here, not per-page.
    // static: 300 → 21600 (owner 2026-10-12, History "refreshes on every entry and is slow"):
    // a static page left the cache after 5 minutes, and the next tap waited on a ~2 s
    // Cloudflare revalidation behind the loading skeleton (measured on production). A static
    // page changes only with a deploy, and a deploy reloads the app (register-sw.tsx).
    staleTimes: { dynamic: 21600, static: 21600 },
    scrollRestoration: true,
    // Lower webpack's peak memory during `next build` (2026-10-15: the Docker build on Railway
    // ran out of heap). A little slower to build, nothing changes in what ships.
    webpackMemoryOptimizations: true,
    /*
      ⛔ NO `inlineCss` (tried 2026-10-27, reverted the same day). It took a cold browser landing from 2.04 to
      1.64 s first paint, but it put the whole 478 kB stylesheet into EVERY document's <head> (1.09 MB of HTML) —
      ahead of the boot F loader's markup — and a document cannot be cached the way an immutable /_next/static
      stylesheet is. In the installed app every launch then re-downloaded and parsed it before the loader could
      paint (owner: "the pwa now shows more white screen and not the Brand loader", and the page showed signed-out
      until the account loaded, which the loader used to cover). A separate, cached stylesheet is right for an app
      people return to. To speed the landing, shrink the stylesheet instead (it ships every page's CSS to every page).
    */
  },
  images: {
    // yt-dlp returns thumbnails from arbitrary CDNs; allow https remotes.
    remotePatterns: [{ protocol: "https", hostname: "**" }],
    // Serve modern formats (AVIF → WebP) so thumbnails/avatars are a fraction of
    // the JPEG/PNG weight, and cache the optimized variants for ~31 days.
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 2_678_400,
    /*
      Image optimization is billed per unique (source image × width), and the
      defaults generate up to SIXTEEN widths per image — 8 device sizes plus 8
      image sizes. Most of them are never the best match for any `sizes`
      attribute this app actually uses, so they are paid-for variants nobody
      downloads.

      These lists keep a rung at every real breakpoint (phone → 2× desktop) and
      at every avatar/thumbnail size the UI asks for. Nothing breaks when a width
      is removed: Next picks the next LARGER rung, so an image is never upscaled
      or blurry — at worst a few kB heavier on an unusual viewport, which the
      AVIF/WebP saving above more than covers.

      Trimming these is safe to revisit; RAISING minimumCacheTTL or narrowing
      `remotePatterns` are the other two levers, and both carry more risk (see
      the note on remotePatterns above).
    */
    deviceSizes: [640, 828, 1080, 1920, 2560],
    imageSizes: [32, 64, 128, 256],
  },
  async headers() {
    return [
      // the landing + downloader pages: Cloudflare serves its copy instead of revalidating every visit (lib/perf/edge-cache.ts)
      // never on an RSC payload request (EDGE_CACHE_MISSING): Cloudflare would file the payload as the page
      ...EDGE_CACHED_SOURCES.map((source) => ({ source, missing: EDGE_CACHE_MISSING.map((m) => ({ ...m })), headers: [{ ...EDGE_CACHE_HEADER }] })),
      {
        // The service worker itself must never be HTTP-cached, or clients keep
        // running an old worker (and old assets) after a deploy — the "my laptop
        // still shows the old UI" bug. Always revalidate it.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
      {
        /*
          The worker's SUBMODULES need the same rule as the worker itself.
          `/sw.js` is only an entry point — it pulls in `/sw/*.js` via
          importScripts(), and its own header says a submodule is often the only
          thing edited in a change.

          Measured live before this: `/sw.js` was correctly `no-store`, while
          `/sw/config.js` came back `public, max-age=7200, must-revalidate`. So a
          fix shipped in a submodule could keep being served from a browser's
          HTTP cache for two hours after deploy, while the entry file that pulls
          it looked fresh — exactly the "my laptop still shows the old UI" class
          of bug the /sw.js rule above exists to prevent, just through the door
          it left open.
        */
        source: "/sw/:path*",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
      {
        // Monetag push's own worker (public/monetag/sw.js, owner 2026-12-11) — a worker file, so never HTTP-cached either
        source: "/monetag/:path*",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
      {
        /*
          Long-lived, revalidation-free caching for assets that ship with the
          build and never change in place.

          These were served `public, max-age=7200, must-revalidate`, which is why
          Cloudflare reported `REVALIDATED` rather than `HIT` for them: the edge
          held a copy but still round-tripped to the origin in Paris on every
          request to be told it was still fresh. For an Africa-primary audience
          that revalidation IS the latency — the bytes were already local.

          Dropping `must-revalidate` lets a Cloudflare PoP serve them outright.
          `stale-while-revalidate` then refreshes in the background, so a
          replaced file still propagates (within a week, or immediately via a
          cache purge) without any request ever waiting on it.

          Deliberately NOT `immutable`: that would promise these filenames can
          never change content, and nothing enforces that. A week of staleness
          is the honest ceiling. `/_next/static/*` is a different case — Next
          content-hashes those filenames, so it already sets `immutable` itself.
        */
        source: "/landing/:file*",
        // the static landing page's scripts (app/route.ts): every URL carries ?v=<content hash>, so a new version is a
        // new URL — a year, immutable, never revalidated (owner brief 2026-10-27)
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        source: "/:dir(login|brand|splash)/:file*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=2592000" },
        ],
      },
      {
        /*
          ── 🔴 A PER-MEMBER JSON API WAS CACHED FOR TWO HOURS (2026-09-14) ─────

          Measured on production with a signed-in member: `GET /api/ai/jobs/<id>`
          came back `Cache-Control: public, max-age=7200, must-revalidate` with
          `cf-cache-status: EXPIRED` — the route sends no Cache-Control of its
          own, Cloudflare's rule stamps its two-hour default on anything
          without one, and the browser then serves the workspace's polling
          fetch from ITS cache: a job that finished at 01:17 still read
          "Replacing the face" at 01:21 and would have until 03:17. EXPIRED
          means the edge had held a copy too — a member-specific answer keyed
          by URL alone.

          `/api/app-version` sets `no-store` itself and Cloudflare answers it
          BYPASS, so an explicit origin header is honoured. This rule first
          covered the Frenz AI, admin and internal groups; on 2026-09-20 the
          owner asked for it to be "wide on all pages", and it now covers every
          API route EXCEPT the ones listed in the lookahead below.

          🔴 THIS RULE OVERRIDES A HANDLER'S OWN Cache-Control — measured on
          `next start` 2026-09-20, the opposite of what the first version of
          this note claimed: with a plain `/api/:path*` rule, /api/flags served
          `private, no-store` instead of its own `public, s-maxage`, and so did
          /api/ads/config and the poster. So the routes that cache ON PURPOSE
          are carved out by name (every route that sets a positive max-age —
          grep `Cache-Control` under app/api for the list; a new one must be
          added here or it silently loses its caching), and everything else —
          including a 400 from /api/tools, a 401 from /api/discovery and a 404
          from /api/posts/<id>, all measured leaving the origin with NO header
          and therefore candidates for two public hours at the edge — is
          no-store. An answer that names no caching policy of its own was
          never meant to be shared.

          `watermark/mark` (2026-10-14) is the download watermark PNG: the same
          handle always draws the same bytes, so it caches for a year.

          The path-to-regexp form: a negative lookahead inside the parameter's
          custom pattern; `(?:/|$)` after a name so /api/flags is kept while
          /api/flagsx is not. Verified against Next's own compiled matcher.
        */
        source:
          "/api/:path((?!ads(?:/|$)|announcement(?:/|$)|ai/jobs/[^/]+/poster(?:/|$)|discovery(?:/|$)|explore/topics(?:/|$)|feed(?:/|$)|flags(?:/|$)|landing/grid-image(?:/|$)|monetag(?:/|$)|posts/|pricing(?:/|$)|sounds/discovery(?:/|$)|tools(?:/|$)|trial/offer(?:/|$)|downloads/batch-items(?:/|$)|wallpaper(?:/|$)|watermark/mark(?:/|$)|profile/[^/]+/hub/|rewards/public(?:/|$)|v1/app/avatar-icon(?:/|$)).*)",
        headers: [{ key: "Cache-Control", value: "private, no-store, max-age=0" }],
      },
      {
        // Same reasoning, for the app icons the manifest and iOS reference.
        source: "/:file(icon|icon-192|icon-512|icon-1024|icon-maskable-512|apple-icon-152|apple-icon-167).png",
        headers: [
          { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=2592000" },
        ],
      },
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // `()` is an EMPTY allowlist — it blocks the feature for EVERY
          // origin, including this site's own top-level document, not just
          // third-party iframes. Real bug found 2026-07-14 (owner report:
          // "the location says permission error when i try to use it"): this
          // categorically blocked navigator.geolocation.getCurrentPosition()
          // site-wide, no matter what the user's actual OS/browser
          // permission was — there was no way to "fix" it on their end. The
          // same blanket block also silently broke every getUserMedia() call
          // in the app: voice-message recording (voice-recorder.tsx) and
          // comment voice/video replies (lib/media/comment-recording.ts).
          // `(self)` allows THIS origin to request the permission — the
          // browser's own permission prompt (and the user's choice) is
          // untouched either way; this only controls whether the feature can
          // be requested here AT ALL.
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), geolocation=(self)",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          /*
            🔴 NO Cross-Origin-Opener-Policy (owner, 2026-11-28: "adjust the header if it will make the measurement
            work"). `same-origin-allow-popups` (since 2026-07-09) made Chrome swap the page into a new browsing-context
            group on every navigation, and Lighthouse / PageSpeed lost the trace: every page — live frenzsave.com
            included — returned NO_NAVSTART and no performance score. Measured: with only this header stripped, the
            same pages scored normally. What it guarded (reverse-tabnabbing via window.opener) modern browsers already
            block for target=_blank links (implicit noopener), and sign-in is a full-page redirect, not a popup.
          */
          // BOTH headers ship, and they are not redundant — they do different jobs:
          //  • enforce  — actually blocks. Permissive script-src so the ad system
          //               keeps working; everything else is real protection TODAY
          //               (form-action is the one that stops an injected form
          //               POSTing credentials off-origin).
          //  • report   — the STRICTER target (script-src without https:/eval).
          //               Blocks nothing; every violation it logs to
          //               /api/csp-report is a concrete origin we'd have to
          //               allow before script-src can be locked down for real.
          //               This is how we get the evidence the earlier
          //               "enforcing blindly could break ads" note asked for,
          //               without gambling revenue to get it.
          { key: "Content-Security-Policy", value: buildCsp("enforce") },
          /*
            ── THE REPORT-ONLY TWIN IS OFF BY DEFAULT (2026-10-04) ────────────

            🔴 IT WAS A PER-PAGEVIEW BILLING TAP, and the note above says why
            without meaning to: its script-src deliberately omits `https:`,
            while features/monetization/inject.ts executes admin-configured ad
            markup from origins that are not knowable at build time. So the
            policy is not occasionally violated — it is violated by DESIGN, by
            every third-party ad script, on every ad-bearing page load.

            Each violation is a browser POST to /api/csp-report, and each POST
            is one Vercel function invocation plus a `console.warn`, which is
            one Observability event. That is a per-request log on the busiest
            path in the product — the thing the owner has twice asked to stop
            paying for ("Fast Origin and observability"), and a standing rule.

            The evidence it was gathering is not lost: it is OPT-IN now. Set
            CSP_REPORT_URI=1 for the run of the nonce + 'strict-dynamic' work
            the comment above defers, read the origins out of the logs, then
            unset it. Gathering evidence for a project nobody has started yet
            is not worth a bill that runs every day.

            The ENFORCING policy is untouched and keeps its report-uri. Its
            script-src is permissive precisely so ads keep working, so it is
            violated rarely — and when it IS, something is genuinely blocked
            and the owner needs to know, because that is how ad revenue breaks
            silently.
          */
          ...(process.env.CSP_REPORT_URI === "1"
            ? [{ key: "Content-Security-Policy-Report-Only", value: buildCsp("report") }]
            : []),
        ],
      },
      {
        // The home page alone may be framed by HOME_EMBED_ORIGINS (owner's portfolio preview).
        // Must stay AFTER "/(.*)": for the same key, the last matching rule wins. Browsers ignore
        // X-Frame-Options when CSP frame-ancestors is present, so SAMEORIGIN above stays as the
        // fallback for very old browsers (which then simply don't embed).
        source: "/",
        headers: [{ key: "Content-Security-Policy", value: buildCsp("enforce", HOME_EMBED_ORIGINS) }],
      },
    ];
  },
  /*
    70 generated downloader pages merged away 2026-08-23 (AdSense "Low value
    content" audit — see the removal note in config/seoPages.ts). Each was a
    real, previously-sitemapped URL, so this redirects it to the platform's
    primary page (301/permanent) rather than letting it 404 — that consolidates
    whatever ranking signal it had earned onto the page that now actually
    answers the query, instead of just discarding it.
  */
  async redirects() {
    /*
      No www → apex redirect (added and removed 2026-10-10). Sign-in started on
      www keeps its PKCE/session cookies on www; a host redirect mid-flow lands
      the callback on the apex without them and the owner could not sign in.
      www pages already carry the apex canonical, which is all Google needs.
    */
    /*
      `statusCode: 301`, not `permanent: true` (owner, 2026-10-29: "permanent (301) redirects"): Next answers
      `permanent: true` with a 308. Search engines treat the two alike, but 301 is what was asked for and what every
      SEO tool reports as "moved permanently".
    */
    return [
      // the platform pages live on download.frenzsave.com since 2026-12-05: one hop straight there, not two
      ...REMOVED_SEO_PAGES.map(({ from, to }) => ({
        source: `/${from}`,
        destination: `https://download.frenzsave.com/${to}`,
        statusCode: 301 as const,
      })),
      // renamed blog posts (2026-10-29: the TikTok guide's new slug) — the old URL was indexed, so it moves, never 404s
      ...BLOG_REDIRECTS.map(({ from, to }) => ({
        source: `/blog/${from}`,
        destination: `/blog/${to}`,
        statusCode: 301 as const,
      })),
    ];
  },
};

/**
 * Optional bundle analyzer. Run `npm run analyze` to render per-route bundle
 * treemaps and catch regressions in First-Load JS as modules are added. Lazily
 * required so a normal build never fails when `@next/bundle-analyzer` isn't
 * installed — it only loads when ANALYZE=true.
 */
function withOptionalAnalyzer(config: NextConfig): NextConfig {
  if (process.env.ANALYZE !== "true") return config;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const withBundleAnalyzer = require("@next/bundle-analyzer")({ enabled: true });
    return withBundleAnalyzer(config);
  } catch {
    console.warn("[next.config] ANALYZE=true but @next/bundle-analyzer is not installed. Run: npm i -D @next/bundle-analyzer");
    return config;
  }
}

export default withOptionalAnalyzer(nextConfig);
