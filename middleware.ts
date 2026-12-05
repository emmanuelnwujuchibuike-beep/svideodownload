import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { isAdmin } from "@/lib/admin";
import { isGuardedAiPath } from "@/lib/auth/ai-public-paths";
import { isAppOnlyPath } from "@/lib/auth/app-only-paths";
import { guestMustLogin } from "@/lib/auth/guest-login-paths";
import { CORS_HEADERS } from "@/lib/api/cors";
import { SUPABASE_COOKIE_OPTIONS } from "@/lib/supabase/cookie-options";
import { SUBSITES } from "@/lib/subsites/registry";
import { routeSubsites, subsiteOf } from "@/lib/subsites/route";
import { isLinkPreviewBot } from "@/lib/seo/link-preview-bots";
import { profileRoute } from "@/lib/social/profile-url";
import { routeWorkerHost } from "@/lib/worker-host";
import { KEEP_MARKER, sessionCookiesToKeep, sessionIsComfortablyFresh } from "@/lib/supabase/session-cookie";

/**
 * The `next` a sign-in redirect carries: the address exactly as asked, query included (code review, 2026-10-30 — a
 * guest opening /search?q=cats or a link with ?ref= came back to the bare path, the search or referral gone). The
 * public form of the address (/chris, not /u/chris). The path alone when the whole would be too long for safeNext
 * (lib/auth/safe-next.ts refuses anything over 512 characters and would fall back to /home).
 */
function signInNext(url: URL): string {
  const asked = `${url.pathname}${url.search}`;
  return asked.length <= 512 ? asked : url.pathname;
}

/**
 * Refreshes the Supabase auth session on each request (so access tokens stay
 * fresh and server components see the right user) and guards protected routes.
 * If Supabase env vars are absent (e.g. the worker), it is a no-op pass-through.
 */
export async function middleware(request: NextRequest) {
  // The container's 30 s health check: no session, no guards, no work (owner 2026-10-12 — no idle usage)
  if (request.nextUrl.pathname === "/api/health") return NextResponse.next();

  // The worker's Railway address is never a second copy of the site — Google indexed it (lib/worker-host.ts, 2026-12-05)
  const workerRoute = routeWorkerHost({ host: request.headers.get("host"), path: request.nextUrl.pathname, search: request.nextUrl.search });
  if (workerRoute.kind === "redirect") return NextResponse.redirect(workerRoute.to, 301);
  if (workerRoute.kind === "robots") return new NextResponse(workerRoute.body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });

  /*
    ── THE PRODUCT SUBDOMAINS (ad.frenzsave.com 2026-12-04, ai.frenzsave.com 2026-12-05) ─────────
    Each is this same app: its host is rewritten to its internal folder (/ads-site, /ai-site), every other path on it
    goes to the main site, and its old frenzsave.com pages move there permanently. Public pages with no session — so no
    Supabase round trip, and nothing below runs for them. lib/subsites/route.ts, the sites in lib/subsites/registry.ts.
  */
  const adsRoute = routeSubsites(SUBSITES, {
    host: request.headers.get("host") ?? "",
    path: request.nextUrl.pathname,
    search: request.nextUrl.search,
    proto: request.headers.get("x-forwarded-proto") === "http" ? "http:" : request.nextUrl.protocol,
  });
  if (adsRoute.kind === "rewrite") return NextResponse.rewrite(new URL(adsRoute.to, request.url));
  if (adsRoute.kind === "redirect") return NextResponse.redirect(adsRoute.to, 308);
  if (subsiteOf(SUBSITES, request.headers.get("host"))) return NextResponse.next();

  /*
    ── PROFILES AT /:handle (owner, 2026-10-17) ─────────────────────────────
    `/chris` is served by app/u/[handle] through a REWRITE (the address bar keeps
    /chris); old `/u/chris` links get a permanent redirect with the query kept.
    Pure string work — no database query, no session. Everything below sees the
    INTERNAL path (/u/chris…), so guards and auth behave exactly as before; every
    pass-through goes through `proceed`, which carries the rewrite.
    See lib/social/profile-url.ts.
  */
  const profile = profileRoute(request.nextUrl.pathname, request.nextUrl.search);
  if (profile?.kind === "redirect") return NextResponse.redirect(new URL(profile.to, request.url), 308);
  const rewriteTo = profile?.kind === "rewrite" ? new URL(profile.to, request.url) : null;
  const proceed = (init?: Parameters<typeof NextResponse.next>[0]) => (rewriteTo ? NextResponse.rewrite(rewriteTo, init) : NextResponse.next(init));
  const path = rewriteTo ? rewriteTo.pathname : request.nextUrl.pathname;

  // Public API + extension endpoints: enable CORS and skip session work.
  if (path.startsWith("/api/v1") || path === "/api/me") {
    if (request.method === "OPTIONS") {
      return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
    }
    const res = NextResponse.next();
    for (const [k, v] of Object.entries(CORS_HEADERS)) res.headers.set(k, v);
    return res;
  }

  // Prefetch requests only warm the route's loading boundary — they don't render
  // user content or navigate, so skip the Supabase auth round-trip. This makes
  // link prefetching (which drives instant navigation) return faster, while real
  // navigations still run the full session refresh + route guards below.
  //
  // App-only routes are the exception for a guest (owner, 2026-10-29): a prefetch header is something any client can
  // send, so with no auth cookie it gets the same login redirect as a real navigation and never a rendered page.
  const appOnly = isAppOnlyPath(path);
  const guestByCookie = !request.cookies.getAll().some((c) => c.name.includes("-auth-token"));
  if (
    request.headers.get("next-router-prefetch") === "1" ||
    request.headers.get("purpose") === "prefetch"
  ) {
    if (!(appOnly && guestByCookie)) return proceed({ request });
  }

  /*
    🔴 THE ADMIN AUTH PAGES ARE PUBLIC, AND MUST BE.

    `/admin/login`, `/admin/forgot-password` and `/admin/reset-password` are the
    three pages an administrator reaches precisely BECAUSE they have no session.
    Guarding them would redirect the login form to the login form — an infinite
    bounce — and would make a password reset impossible for the one person who
    needs it.

    Matched as exact paths, not `startsWith`. A prefix test would also exempt
    anything an attacker could append (`/admin/login/../secrets`), and Next's
    normalisation is not something to lean on for an authorization decision.
  */
  const ADMIN_PUBLIC_PATHS = new Set([
    "/admin/login",
    "/admin/forgot-password",
    "/admin/reset-password",
  ]);
  const isAdminPublic = ADMIN_PUBLIC_PATHS.has(path);

  /*
    ── 🔴 FRENZ AI IS GUARDED HERE, NOT IN ITS PAGES ─────────────────────────

    Owner, 2026-09-09: "the ai pages still doesnt cache and open instant like
    the download history, it should cache and not load on every entry."

    They did not, and it was my doing. The standing rule made Frenz AI
    signed-in only, and I implemented that INSIDE each page — `createClient()`
    then `getUser()` — which forces the route dynamic. Every entry then paid a
    Supabase round-trip before a single byte of HTML, on three pages that were
    previously ISR and instant. The auth requirement was right; where I put it
    was wrong.

    Here it costs nothing, because of the branch below: a visitor with NO auth
    cookie is redirected without any `getUser()` at all, and a signed-in one on
    a fresh token takes the fast path. Same guarantee, none of the latency —
    and the pages go back to being cacheable.

    ⚠️ This does NOT replace the API-side gate. `resolveAiSubject` still refuses
    an anonymous subject on every AI route, because §21 requires the backend to
    enforce it independently — middleware protects pages, not endpoints, and a
    direct fetch never passes through a page.
  */
  /*
    🟢 2026-10-05: exactly `/ai` (the welcome page) is open to guests — owner
    replaced the 09-09 rule. Every `/ai/*` tool is still guarded. See
    lib/auth/ai-public-paths.ts.
  */
  const needsGuard =
    path.startsWith("/account") ||
    isGuardedAiPath(path) ||
    path.startsWith("/studio") ||
    (path.startsWith("/admin") && !isAdminPublic);

  // Signed-in visitors don't need the marketing page — they get the app.
  //
  // This redirect lives HERE rather than in app/page.tsx because the page had
  // to call cookies() + getUser() to make the decision, and reading cookies()
  // opts the whole route out of static generation. `/` is the first page a new
  // visitor ever loads, so it must stay a CDN-cached static document — the
  // biggest single lever on its cold-entry time (docs/FEATURE_21_LANDING.md §4).
  // Anonymous visitors fall through the no-auth-cookie branch below and never
  // pay for any auth work at all.
  //
  // Share Target is the exception, and it fails SILENTLY if forgotten:
  // manifest.ts posts shared links to `/` as a GET with ?url=/?text=, and the
  // paste-a-link tool that handles them lives on the landing page. Redirecting
  // those to /home would swallow every "share into Frenz" from a signed-in
  // user — which is most of them. Keep this in sync with lib/share-target.ts
  // and manifest.ts's share_target.action if the tool ever moves.
  // A signed-in visitor's `/` goes to the download page — the ONE experience
  // since the Full Bleed merge (owner, 2026-10-09: "let there be only one
  // experience which is the Download experience"). `/home` is no longer rewritten
  // to the download page: it is the complete feed, the bottom nav's Feed tab, and
  // it guards itself. An app installed when `/home` was the start_url still lands
  // on the download page: the service worker sends a referrer-less `/home` launch
  // to /launch.html (public/sw/routes.js), which goes to /downloads.
  // `?guest=1` stays too: /downloads sends a member there when Supabase can't be reached (owner, 2026-11-02, the paused
  // project — "/" bounced to /downloads, which bounced to a /login that couldn't load). The landing needs no database.
  const isLandingRedirect =
    path === "/" &&
    !request.nextUrl.searchParams.has("url") &&
    !request.nextUrl.searchParams.has("text") &&
    !request.nextUrl.searchParams.has("guest");
  const toHome = () => NextResponse.redirect(new URL("/downloads", request.url));
  /*
    Signed in until the browser is cleared (owner, 2026-10-29): once a day, the session cookies go back out from the
    SERVER with their full 400 days — Safari caps the ones auth-js writes from the page at 7 days. Headers only: no
    request to Supabase, nothing changed in the cookie. See sessionCookiesToKeep.
  */
  const keepSession = (res: NextResponse) => {
    const keep = sessionCookiesToKeep(request.cookies.getAll());
    if (!keep.length) return res;
    for (const c of keep) res.cookies.set(c.name, c.value, { ...SUPABASE_COOKIE_OPTIONS, maxAge: 400 * 24 * 60 * 60 });
    res.cookies.set(KEEP_MARKER, "1", { ...SUPABASE_COOKIE_OPTIONS, httpOnly: true, maxAge: 24 * 60 * 60 });
    return res;
  };

  // No Supabase auth cookie → the visitor is definitely signed out. Skip the
  // getUser() network round-trip entirely (the biggest latency on a cold entry).
  // Protected routes still bounce to /login; everything public passes straight
  // through with no auth work — this is what makes first loads fast.
  const cookies = request.cookies.getAll();
  const hasAuthCookie = cookies.some((c) => c.name.includes("-auth-token"));
  if (!hasAuthCookie) {
    // `guestMustLogin`: member pages whose own first line is a /login
    // redirect — answered here so a guest never pays a server render for it.
    // See lib/auth/guest-login-paths.ts (and why it is NOT `needsGuard`).
    // owner, 2026-10-28: a guest asking for the member Home (/downloads — an old link, a bookmark, a nav tap) gets the
    // landing, which IS the downloader for guests — never a login wall in front of a free download
    if (path === "/downloads") return NextResponse.redirect(new URL("/", request.url));
    // owner, 2026-10-31: a guest's Friends is the locked, empty hub — served from the static build (app/(app)/guest/
    // friends), not a per-request render; the address stays /friends
    if (path === "/friends") return NextResponse.rewrite(new URL("/guest/friends", request.url), { request });
    // App-only routes (lib/auth/app-only-paths.ts): a guest is sent to sign in before any render — never a feed,
    // post, reel, profile or sound in the HTML. `next` keeps the address the visitor asked for (/chris, not /u/chris),
    // its query included.
    if (needsGuard || appOnly || guestMustLogin(path)) {
      /*
        A LINK-PREVIEW fetcher (WhatsApp, X, iMessage, Telegram… — lib/seo/link-preview-bots.ts) gets the share card
        instead (code review, 2026-10-30): a shared /chris, sound or reel link drew the LOGIN page's preview. The card
        is the title, description and picture only (app/api/share-card) — never the page. Search and ad crawlers are
        not preview fetchers: Googlebot and AdSense still get the redirect below.
      */
      if (appOnly && (request.method === "GET" || request.method === "HEAD") && isLinkPreviewBot(request.headers.get("user-agent"))) {
        const card = new URL("/api/share-card", request.url);
        card.searchParams.set("path", path);
        card.searchParams.set("to", signInNext(request.nextUrl));
        return NextResponse.rewrite(card);
      }
      const redirectUrl = new URL("/login", request.url);
      redirectUrl.searchParams.set("next", signInNext(request.nextUrl));
      return NextResponse.redirect(redirectUrl);
    }
    return proceed({ request });
  }

  // Fast path: the access token is still comfortably valid, so there is nothing
  // to refresh and no page downstream will try to (the freshness margin is set
  // above auth-js's own — see sessionIsComfortablyFresh). Skip the round-trip.
  //
  // This REPLACES a blanket "skip auth for any RSC navigation" bypass, which was
  // a real bug (owner, recurring: "the message page keeps reloading like it's
  // re-logging me in, and the back-swipe sits on the F loader"). That bypass
  // made middleware skip the session refresh on exactly the paths a soft nav and
  // EdgeSwipeBack's `router.back()` take — so when the access token HAD expired
  // (returning to the PWA after an hour away, the common case for a back-swipe),
  // the refresh fell to the Server Component, which cannot persist the rotated
  // single-use token. The rotation was burned on every such request, the cookie
  // kept replaying the dead token, and `getUser()` then failed for real —
  // surfacing as a bounce through /login, indistinguishable from being logged
  // out. Keying on the token's ACTUAL expiry instead of the request type is both
  // safer (a stale token now always refreshes HERE, where cookies can be
  // written) and faster (a fresh token now skips the round-trip on full document
  // loads too, which always paid for it before).
  //
  // Guarded routes are deliberately excluded: their decision is an authorization
  // one, so they always verify against the auth server rather than trusting an
  // unauthenticated cookie hint.
  // A comfortably-fresh access token means signed in — the same trust this
  // fast path already extends to every unguarded route. Bounce to /home without
  // paying for a getUser() round-trip; /home guards itself regardless.
  if (isLandingRedirect && sessionIsComfortablyFresh(cookies)) return keepSession(toHome());

  if (!needsGuard && sessionIsComfortablyFresh(cookies)) {
    return keepSession(proceed({ request }));
  }

  let response = proceed({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return response;

  const supabase = createServerClient(url, anon, {
    // Middleware is the ONLY writer that can persist a rotated refresh token
    // (see lib/supabase/session-cookie.ts), so it is the single most important
    // place these flags are correct — it's what re-writes the cookie on every
    // refresh. Must match the server + browser clients exactly.
    cookieOptions: SUPABASE_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(
        cookiesToSet: { name: string; value: string; options?: CookieOptions }[],
      ) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = proceed({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  // Time-boxed (5s): this await sits on the critical path of EVERY document
  // load that carries an auth cookie — nothing paints until it settles. A
  // stalled socket to Supabase's auth endpoint (flaky mobile network, waking
  // laptop, upstream outage) used to hold the whole tab on a blank/loader
  // state indefinitely — the "app stuck at loading" symptom (see
  // docs/STARTUP_AUDIT.md). On timeout the request passes through
  // un-refreshed: every page still runs its own auth guard, and the next
  // successful request refreshes the session cookie.
  const AUTH_TIMEOUT_MS = 5000;
  let user: Awaited<ReturnType<typeof supabase.auth.getUser>>["data"]["user"] = null;
  // true only when the AUTH SERVER said this session is no good (a 4xx) — never for a network blip, which getUser()
  // also reports as "no user" without throwing. Only then may the cookies be cleared (below).
  let sessionRejected = false;
  try {
    const result = await Promise.race([
      supabase.auth.getUser(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("auth timeout")), AUTH_TIMEOUT_MS)),
    ]);
    user = result.data.user;
    const status = (result.error as { status?: number } | null)?.status ?? 0;
    sessionRejected = !user && status >= 400 && status < 500;
  } catch {
    // Fail CLOSED for /admin (its pages re-check admin server-side too, but
    // the middleware gate shouldn't silently disappear on a slow network);
    // everything else passes through and self-guards.
    if (path.startsWith("/admin") && !isAdminPublic) {
      return NextResponse.redirect(new URL("/admin/login", request.url));
    }
    return response;
  }

  const { pathname } = request.nextUrl;
  const isProtectedAdmin = pathname.startsWith("/admin") && !isAdminPublic;
  // a cookie that turned out to be dead is a guest too: app-only routes bounce to sign-in (owner, 2026-10-29)
  const isProtected = pathname.startsWith("/account") || appOnly || isProtectedAdmin;

  if (!user && isProtected) {
    /*
      An unauthenticated visitor to /admin goes to the ADMIN login form, not the
      member one. The member form has no idea what to do with `next=/admin` for
      someone who turns out not to be an administrator, and it would sign them
      into the app instead — leaving them looking at the feed wondering why.
    */
    const redirectUrl = new URL(isProtectedAdmin ? "/admin/login" : "/login", request.url);
    // the admin lock's emailed links carry their token in the query (/admin/unlock/new-pin?t=…): keep it through sign-in.
    // A member route keeps its query too (/search?q=…, a ?ref= link — code review, 2026-10-30).
    redirectUrl.searchParams.set(
      "next",
      isProtectedAdmin ? (pathname.startsWith("/admin/unlock/") ? pathname + request.nextUrl.search : pathname) : signInNext(request.nextUrl),
    );
    return NextResponse.redirect(redirectUrl);
  }

  /*
    /downloads is a static page (2026-11-02), so the sign-in check it used to make lives here, on the stale-token path
    only. A fresh token never gets here.
  */
  /*
    🔴 2026-11-05 (owner: "refreshing the landing page leads to the sign in page … the landing page from Google leads
    to sign up instead of landing"): a DEAD session is a guest, and a guest's /downloads is the landing (the 10-28 rule
    above) — never a sign-in wall. This used to send it to /login, so anyone holding an expired cookie (many, after the
    11-02 pause) went landing → /downloads (the landing's inline script follows ANY auth cookie) → /login, every visit.
    The dead cookies are cleared on the way, so the landing's script has nothing left to follow: one hop, then the
    static landing for good.
  */
  const clearDeadSession = (res: NextResponse) => {
    if (sessionRejected) {
      for (const c of request.cookies.getAll()) {
        if (c.name.includes("-auth-token")) res.cookies.set(c.name, "", { ...SUPABASE_COOKIE_OPTIONS, maxAge: 0 });
      }
    }
    return res;
  };
  // Only a REJECTED session leaves /downloads. "No user" from a network blip is not a verdict: the member keeps the
  // page (redirecting it to / without clearing would loop — the landing's script would send it straight back).
  if (!user && sessionRejected && pathname === "/downloads") return clearDeadSession(NextResponse.redirect(new URL("/", request.url)));
  // the same dead cookie on the landing itself: cleared here, so its inline script does not send it to /downloads
  if (!user && isLandingRedirect) return clearDeadSession(response);

  // Stale-token path: the session just refreshed above, so `user` is verified.
  // A cookie that turned out to be dead falls through to the static landing —
  // same as before this moved out of app/page.tsx.
  if (user && isLandingRedirect) return toHome();

  /*
    Admins only for /admin.

    🔴 THIS IS A CONVENIENCE, NOT THE SECURITY BOUNDARY. It turns a wrong URL
    into a tidy redirect instead of a rendered error, and that is all it is
    trusted to do. The real authorization is re-decided server-side on every
    protected request by `lib/admin/require-admin.ts` — which every admin page,
    every /api/admin route and every admin server action calls. Deleting this
    block would open nothing; the matcher below not covering a future route
    would open nothing either. Both of those WOULD be holes if this were the
    only check, which is exactly why it is not.

    A signed-in NON-admin goes to `/`, not to the admin login form: offering the
    form implies signing in again might help, and it confirms /admin is a real
    surface worth attacking.
  */
  if (user && isProtectedAdmin) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    if (!isAdmin(profile?.role, user.email)) {
      return NextResponse.redirect(new URL("/", request.url));
    }
  }

  return response;
}

export const config = {
  matcher: [
    /*
      🔴 `launch.html` is excluded, and it is the most latency-critical exclusion
      in this list (2026-08-11).

      It is the PWA's cold-entry loader: a hand-written static file in `public/`
      whose entire job is to be on screen before the origin answers. It contains
      no user data and reads no session, so there is nothing for this middleware
      to do to it — but the matcher does not exclude `.html`, so every request
      for it was still entering the auth path above. For a signed-in member
      whose access token is not comfortably fresh — which is precisely the state
      of an installed app being opened after a few hours away, the single most
      common cold entry there is — that means a Supabase `getUser()` round-trip
      (~290ms, up to a 5s timeout) sitting in front of the document whose whole
      purpose is to remove the wait. The loader was queued behind the wait it
      exists to cover.

      Measured live before this change: `x-vercel-cache: MISS` on every request,
      because a middleware invocation makes the response uncacheable at the edge
      — a static file that could have been served from the CDN never was.
    */
    /*
      🔴 `.well-known` and `.apk` EXCLUDED 2026-08-23 — both are Android-install
      blockers, and both were silently broken by being matched here.

      • `/.well-known/assetlinks.json` is fetched by ANDROID ITSELF, with no
        cookies and no browser session, to verify the app owns this domain. A
        request entering the auth path can be redirected, delayed, or served
        with `Cache-Control: private` — any of which fails verification, and the
        only symptom is the installed app showing a Chrome address bar with no
        error anywhere to explain it. Google's spec also requires this path be
        served directly, without redirects.

      • `/downloads/frenzsave.apk` is a static binary in `public/`. Every other
        static asset here is excluded by EXTENSION (svg/png/jpg/…), and `.apk`
        was simply not on that list — so the APK download was the one static
        file in the app still routed through Supabase auth. That makes the
        response uncacheable at the edge (a ~40 MB binary re-fetched from the
        origin every time) and puts a session round-trip, with its redirect
        paths, in front of a file the browser is expecting to stream to the
        download manager.

      Both are public, contain no user data, and have nothing this middleware
      can usefully do to them.
    */
    /*
      🔴 PART 10 (2026-10-09): the service worker, its modules, the manifest
      and every other static file type are EXCLUDED too.

      Measured on production logs (46 minutes, 2,492 middleware invocations):
      1,355 of them — 54% — were `/sw.js` and its eight `/sw/*.js` imports,
      re-fetched on every update check (`updateViaCache: "none"`), plus 50 for
      `/manifest.webmanifest`. None of them carries user data or needs a
      session; each still paid an Edge Middleware invocation and, for a signed-in
      member with a stale token, a Supabase Auth round trip. Their headers
      (no-store for the worker, the CSP) come from next.config.ts and apply
      without this middleware.
    */
    /*
      `/frenz-ai` WAS excluded here (2026-10-09: static explainers, an Edge invocation for nothing). It is matched
      again since 2026-12-05: those pages moved to ai.frenzsave.com and the middleware is what redirects the old
      addresses there (lib/subsites/route.ts). Only old links reach it now.
    */
    /*
      `/landing-sections` (2026-10-19): the landing's lower sections as static JSON, built once and
      served from the CDN (app/landing-sections/route.ts). It reads no session; a middleware run would
      only make it uncacheable at the edge and bill an invocation per scrolling visitor. Exact path only.
    */
    "/((?!_next/static|_next/image|favicon.ico|icon|apple-icon|opengraph-image|twitter-image|launch.html|sw\\.js|sw/|manifest\\.webmanifest|landing-sections$|\\.well-known|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|apk|js|css|woff|woff2|mp4|webm|mp3)$).*)",
  ],
};
