"use client";

import type { ComponentType, ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { useScrollDirection } from "@/lib/dom/use-scroll-direction";
import { useResumeViewportRepair } from "@/lib/pwa/resume-viewport";
import { warmAvatars } from "@/components/ui/stable-avatar";
import { useEffect, useRef, useState } from "react";

import { PressIcon } from "@/components/motion/press-icon";
import { useAiGlassTier } from "@/features/ai/design/glass-tier";
import { FrenzPersonSolid } from "@/components/icons/frenz-icons";
import { ChatsIcon, FeedIcon, HistoryIcon, HomeIcon } from "@/features/frenz-ui/icons";
import { FIRST_WARM_ROUTE, GUEST_WARM_ROUTES, afterPageLoad } from "@/features/app-shell/warm-routes";
import { useEntitlements } from "@/features/auth/use-entitlements";
import { useQuery } from "@/features/data";
import { INBOX_KEY, loadInbox, primeInboxFromDevice, type Inbox } from "@/features/social/inbox";
import { haptic } from "@/lib/motion/haptics";
import { playSound } from "@/lib/notifications/sound-fx";
import { hasAuthCookie } from "@/lib/auth/has-auth-cookie";
import { isSlowConnection } from "@/lib/pwa/use-network-status";
import { cn } from "@/lib/utils";
import { isProfilePath, profilePath } from "@/lib/social/profile-url";

/**
 * Bottom navigation — a FLOATING GLASS PILL (owner, 2026-10-09: "a genuinely
 * floating Instagram/WhatsApp-inspired glass bottom navigation with visible left
 * and right margins … do not turn it into a full-width bottom bar").
 *
 * This reverses the 2026-08 edge-to-edge opaque bar ("only native apps will have
 * glass floating nav"), on the owner's newer, explicit instruction:
 *
 *   · Centred, `calc(100% - 28px)` wide (14 px of page visible on each side),
 *     capped at 560 px, fixed `--frenz-nav-gap` above the bottom — low, just
 *     clear of the home indicator (~22 px up on an iPhone, 8 px with no inset;
 *     owner: "it shouldn't float much too high"). Centred by `inset-x-0 mx-auto`, not a
 *     transform, so the scroll-away transform below never fights the centring.
 *   · `.frenz-nav-glass` (globals.css): translucent white (dark glass in dark
 *     mode and over reels), a 12 px backdrop blur, a hairline border, one
 *     restrained shadow — with the `.ai-glass` fallback tiers (reduced blur on a
 *     constrained device, translucent without backdrop-filter support, solid for
 *     reduced transparency). No full-width backing anywhere behind it.
 *   · A fixed height (`--frenz-nav-height`) so the room every page reserves,
 *     `--frenz-nav-clearance`, is exact rather than estimated.
 *
 * Labels stay under every glyph (owner, 2026-10-09: "add description to the
 * landing bottom NAVs"). The ACTIVE tab swaps to its solid glyph in the brand
 * blue (`text-primary`) with a couple of px of CSS lift — no glow, no halo, no
 * pulse. Destinations are this app's real ones. Every tab tap fires the shared
 * haptic + the soft nav "tap" tone.
 *
 * Perf: nothing in this bar animates at rest — no blur, shadow or fill ever
 * transitions, and the old 15 s `attract-loop` pulse on the Feed tab is gone.
 * Only the tap-driven lift and PressIcon's press scale ever move.
 */
/*
  ── Bolder 3D (owner, 2026-08-16: "more 3D… more contrast… more darker…
  more lively") — the SHADOWS deepen here to match the marketing nav's,
  static and free exactly as before. The base COLOUR stays
  `text-muted-foreground`, unlike the marketing nav's darker slate: this
  file's immersive (Reels) variant below re-tints every inactive glyph white
  via a selector keyed on the literal class name
  `[&_.nav-ink]:!text-white/85` — swapping the
  class here would silently stop that selector matching and un-white the
  Reels nav over video, which is a distinct, already-hard-won piece of UI
  (see its own extensive comment below) this pass has no reason to touch.
  The non-immersive bar below gets the darker lining/elevation instead,
  which reaches the same "more contrast, more premium" ask without moving
  a class every other selector in this file depends on.
*/
/*
  🔴 NO DROP-SHADOW (owner, 2026-08-30: "Remove this blue shadow from the feed
  button", with a screenshot of the glyph haloed in indigo).

  It was `drop-shadow(0 4px 10px rgba(79,70,229,0.7))` — a 70%-opacity indigo
  glow under whichever tab was active. At that opacity and blur it does not read
  as elevation, it reads as the icon bleeding colour onto the bar, and it was
  the loudest thing on an otherwise flat, solid nav.

  The active state is carried by `text-primary` alone now, which is the same
  signal every other surface in the app uses. A previous pass already removed a
  BLACK drop-shadow from this constant for the same reason; this removes the
  colour one it left behind.
*/
// The design's active ink (design/*.dc.html, 2026-10-18): the violet stop, 4.95:1 on the active capsule.
const GLYPH_ACTIVE = "text-[#7B5CF0]";
// Inactive glyphs and labels are `text-foreground` (near-black, white in dark mode). The
// immersive Reels variant re-tints them white via a selector keyed on that literal class
// name (`[&_.nav-ink]:!text-white/85`) — rename the class and that selector stops
// matching.
const GLYPH_INACTIVE = "nav-ink text-frenz-ink/80";

/*
  🔴 THE EXACT SHAPE OF THE OWNER'S REFERENCE (2026-10-15, with a screenshot of
  the iOS glass tab bar): a wide fully-rounded pill of labelled tabs, the
  ACTIVE tab a soft grey capsule inside it with its icon and label in blue, and
  a SEPARATE round glass button standing beside the pill (Profile here, where
  the reference has Search). Inactive icons and labels are near-black. Over
  /reels the same pill is dark glass, so the capsule turns to white there.
*/
// The design's soft violet capsule (design/*.dc.html): a 20 px-radius tile inside the 26 px bar.
/* The active tab is marked by ONE glass LENS that springs between tabs (owner, 2026-10-31, the "Frenz · Glass Bottom
   Nav" reference) — not a tile per tab. The look and the slide are pure CSS (globals.css .frenz-nav-lens), driven by
   the active index (--i): this file ships on every cold entry, where the JS budget is counted to the byte. */

/*
  Five equal columns across the pill, each the pill's full height — so every tab
  is a full-height target, not just its glyph — with a visible keyboard focus
  ring inside the pill's curve.
*/
const TAB_CLASS =
  "relative flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-[3px] rounded-2xl px-0.5 min-[380px]:px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary";

/**
 * `marketing` is still accepted from the marketing layout but no longer changes the
 * tab set: since the Full Bleed merge (owner, 2026-10-09) there is one bar,
 * chosen only by whether the visitor is signed in.
 */
/** Text to Video and Image to Video, in either door (/ai or /studio/ai). */
export const AI_CREATION_SCREEN = /^\/(studio\/)?ai\/(text-to-video|image-to-video)\/?$/;

export function MobileNav({
  marketing: _marketing = false,
}: {
  marketing?: boolean;
}) {
  const pathname = usePathname();
  /*
    Scroll-away nav (owner, 2026-08-31: "i want the bottom nav in the landing
    pages and download page to hide when scrolling down").

    The surface is no longer named here. It is wherever a real docked ad bar
    exists to take the nav's place — see `hideForScroll` below. /home, /reels
    and the messaging surfaces mount no such bar, so they keep their nav
    exactly as before without needing to be listed.
  */
  const scrollDir = useScrollDirection();
  // Writes html[data-glass="reduced"] on a constrained device, which drops the
  // nav's blur (see `.frenz-nav-glass`). Once per mount; no timer, no listener.
  useAiGlassTier();
  // iOS resumes with a stale viewport and the nav floats mid-screen (lib/pwa/resume-viewport.ts)
  useResumeViewportRepair();
  const router = useRouter();
  const { handle, ready } = useEntitlements();
  /*
    THE MEMBER TABS FROM THE FIRST FRAME (owner, 2026-11-01: "after landing the bottom NAV still shows the landing
    bottom NAV before signing in and loading"). `handle` arrives after hydration, so the server and the first client
    frame used to draw the GUEST set (Home → /, Friends) on /downloads. Until the member check answers, BOTH sets are in
    the DOM and the pre-paint script (boot-splash THEME_JS) picks one with `html.frenz-member` from the sign-in cookie —
    no request, nothing added to the first paint. Once it answers, only the real set renders and the mark follows it
    (an expired session goes back to the guest set).
  */
  const memberSet: "member" | "guest" | "both" = handle ? "member" : ready ? "guest" : "both";
  useEffect(() => {
    if (ready) document.documentElement.classList.toggle("frenz-member", !!handle);
  }, [ready, handle]);
  // Cached-first: shows the last-known unread count instantly, updates live via
  // the realtime inbox subscription (InboxRealtimeTracker). `revalidateOnFocus:
  // false` so an iOS back-swipe / app resume never refetches the inbox just to
  // repaint this badge — that blanket refetch was part of the "message page
  // reloads on swipe back" report (owner, 2026-07-21). This component is mounted
  // on every signed-in surface, so it's also what keeps INBOX_KEY frozen
  // app-wide (the cache's opt-out is reference-counted — see cache.ts).
  // the badge and Chats paint from this account's saved inbox on a cold start; the fetch below refreshes it
  useEffect(() => {
    if (handle || hasAuthCookie()) primeInboxFromDevice();
  }, [handle]);
  const { data: inbox } = useQuery<Inbox>(INBOX_KEY, loadInbox, { revalidateOnFocus: false });
  const unread = inbox?.unread ?? 0;
  /*
    Decode the inbox's avatars as soon as the inbox is in hand, on any page —
    not when Chats mounts (owner, 2026-10-10: the chat avatars "delay to load on
    first or anytime, it shouldn't even be noticeable"). By the time Chats is
    tapped every face is decoded and paints in the frame it mounts. Idle-time,
    and already-decoded URLs cost nothing.
  */
  // the first screenful only — Chats loads the rest as they scroll near (conversation-list VISIBLE_AVATAR_ROWS)
  const inboxAvatars = (inbox?.conversations ?? []).slice(0, 12).map((c) => c.avatarUrl ?? c.other?.avatarUrl ?? "").join("|");
  useEffect(() => {
    if (!inboxAvatars) return;
    const run = () => warmAvatars(inboxAvatars.split("|"));
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    if (idle) idle(run);
    else setTimeout(run, 300);
  }, [inboxAvatars]);

  /*
    🔴 `/profile` for a guest, not `/account` (owner, 2026-08-16: "i want it
    shared across all just like the previous bottom nav" — merging this nav
    with the marketing-only copy surfaced the discrepancy). `/account` is an
    (app)-group settings page with its own auth guard, so a signed-out
    visitor tapping Profile landed on a login redirect instead of the
    marketing doorway the OTHER nav correctly used. `/profile` is that
    doorway (app/(marketing)/profile).
  */
  const profileHref = handle ? profilePath(handle) : "/profile";
  const profileActive = isProfilePath(pathname) || pathname.startsWith("/account") || pathname.startsWith("/profile");
  /*
    Surfaces where the CONTENT is full-bleed video and the nav should float over
    it rather than slab across it — see the note on the <nav> below. Only /reels
    today; a future full-screen player surface joins by adding its prefix here,
    which is the whole reason this is a named condition and not an inline test.
  */
  const immersive = pathname.startsWith("/reels");
  /*
    The AI creation screens (owner, 2026-10-19, steps 18–19: "Hide the bottom tab bar on this screen") — their
    own glass Generate bar takes the bottom of the screen. Hidden the same way as on scroll: by transform, so
    the nav keeps publishing its height.
  */
  // Reels too (owner, 2026-11-05): its bottom is the comment bar; exit is the close button or a back swipe
  const creationScreen = AI_CREATION_SCREEN.test(pathname) || immersive;

  // Warm the primary destinations once so the FIRST tap opens instantly — dynamic
  // routes (Messages/Friends) otherwise fetch on first navigation, which felt like
  // "tap twice before it opens". Runs after mount so it never blocks first paint.
  // Skipped entirely on data-saver/2G — this fires unconditionally regardless
  // of whether the user ever taps those tabs, unlike the hover/press-triggered
  // prefetches below (onWarm/onPointerDown), which stay on: those only spend
  // bandwidth once the user has already shown real intent to navigate there.
  //
  // 🔴 `/feed` and `profileHref` warmed from HERE specifically (owner,
  // 2026-08-18: "i want the feed page start loading immediately the landing
  // page and download page opens... just like the history page"). This
  // component is what's mounted on both of those — the marketing nav and
  // `/downloads`' own bare `<MobileNav />` — so it's the one place a single
  // addition reaches both without duplicating the effect. Paired with each
  // route's own `loading.tsx` (feed/home/account all have one, mirroring
  // `home/loading.tsx`'s original): that gives the route a static Suspense
  // boundary to actually prefetch INTO — without it, this prefetch had
  // nothing to warm but the page's own inline (non-prefetchable) Suspense.
  //
  // `/account` (Settings) ADDED (owner, 2026-08-23: "feed page, profile page
  // and settings page... load immediately the Download page opens... like
  // the history page") — feed and profile were already here; settings was
  // the one signed-in destination this effect hadn't reached yet, even
  // though `account/loading.tsx` already existed for it to warm into.
  //
  // `/history` and `/studio/ai/history` ADDED (owner, 2026-09-14: "the history
  // pages still don't open instantly") — the tab warmed `/history` only on
  // pointer-down, which is too late on a phone that taps; the AI history had
  // no warm at all. Both have a loading.tsx to warm into.
  //
  // 🔴 GUESTS GET THE PUBLIC TABS ONLY (2026-10-05, measured on a production
  // build). The list below is for MEMBERS and is unchanged. A signed-out
  // visitor was warming all eight too: `/account` and `/studio/ai/history`
  // bounce straight to /login, and `/home`, `/friends`, `/messages` are
  // `private, no-store` server renders of member pages a guest never sees a
  // tab for — five server renders per idle signed-out page view, for nothing.
  // A guest now warms only the tabs a guest has: Feed, History, Profile.
  useEffect(() => {
    if (isSlowConnection()) return;
    const member = !!handle || hasAuthCookie();
    const routes = member
      ? ["/home", "/friends", "/messages", "/account", "/history", "/studio/ai/history", profileHref]
      : GUEST_WARM_ROUTES;
    /*
      History FIRST, but no longer before the page has loaded (owner, 2026-10-27: "Download and landing must load
      below 2s in slow 4G"). Warming it at mount pulled /history RSC + ~25 chunks in while the cold entry page was
      still loading. It now leads the queue the moment the page has loaded, so it still never waits behind the
      other tabs (the 2026-10-10 History-tap measurement), and the entry page gets the whole connection first.
    */
    // one tab per warm-up slot (2026-11-01, warm-routes.ts): History first, then the rest — never all in one burst
    const ordered = [...((routes as readonly string[]).includes(FIRST_WARM_ROUTE) ? [FIRST_WARM_ROUTE] : []), ...routes.filter((r) => r !== FIRST_WARM_ROUTE)];
    const cancels = ordered.map((r) => afterPageLoad(() => router.prefetch(r)));
    return () => {
      for (const c of cancels) c();
    };
  }, [router, profileHref, handle]);

  /*
    Every "See all" on the page warms too (owner, 2026-11-02: "all See all buttons should prefetch also but one at a
    time from the top"). Looked for once the page has loaded (so late sections are there), then each joins the same
    one-at-a-time queue as the tabs, top first. Not on a slow connection or with Data Saver.
  */
  useEffect(() => {
    if (isSlowConnection()) return;
    let cancels: (() => void)[] = [];
    let gone = false;
    // the finder is its own chunk, fetched only now — never part of a page's first load
    const find = afterPageLoad(() => {
      void import("@/features/app-shell/see-all-warm").then(({ seeAllHrefs }) => {
        if (gone) return;
        const here = window.location.pathname + window.location.search;
        cancels = seeAllHrefs(document, window.location.origin, here).map((h) => afterPageLoad(() => router.prefetch(h)));
      });
    });
    return () => {
      gone = true;
      find();
      for (const c of cancels) c();
    };
  }, [router, pathname]);

  // Publish the nav's real height (already includes the home-indicator
  // safe-area pad) as `--frenz-bottomnav-h`, so a fixed bar elsewhere (the
  // marketing pages' bottom ad, features/monetization/top-banner-ad.tsx) can
  // dock directly above it without hardcoding a height. Ported from the
  // marketing-only nav this component now replaces — see the module doc.
  const navRef = useRef<HTMLElement | null>(null);
  /*
    🔴 2026-11-27 (owner): "make the bottom NAV pure white and not liquid glass, and the text colour shouldn't have to
    change on background colour." The bar is solid white now, so its ink is fixed — the backdrop watcher that turned
    the ink white over dark pages, pictures and video (nav-backdrop.ts) no longer runs, and nothing probes the page
    on scroll for it any more.
  */
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = navRef.current;
    const root = document.documentElement;
    if (!el) return;
    /*
      The FLOATING nav occupies its own height PLUS the gap under it, so that sum
      is what is published — a bar docking "above the nav" must clear the pill,
      not stop inside the gap. 0 when the nav is not displayed (lg and up).
    */
    const setH = () => {
      const h = el.offsetHeight;
      const gap = Number.parseFloat(getComputedStyle(el.parentElement ?? el).bottom) || 0;
      root.style.setProperty("--frenz-bottomnav-h", `${h ? Math.round(h + gap) : 0}px`);
    };
    setH();
    const ro = new ResizeObserver(setH);
    ro.observe(el);
    // The gap follows the safe-area inset, which changes on rotation.
    window.addEventListener("orientationchange", setH);
    return () => {
      ro.disconnect();
      window.removeEventListener("orientationchange", setH);
      root.style.setProperty("--frenz-bottomnav-h", "0px");
    };
  }, []);

  /*
    🔴 THE NAV ONLY STEPS ASIDE FOR SOMETHING THAT IS ACTUALLY THERE
    (owner, 2026-08-31: "on landing and download page the bottom nav hides but
    no bottom banner shows").

    This was gated on the PATHNAME alone — `/` or `/downloads` — on the premise
    that the ad bar would rise into the space the nav vacated. Nothing checked
    whether it had. When the bar had no fill (no configured zone, or a
    configured one the network did not fill, which is most of the time) the
    navigation slid away and left a gap. The whole point of the choreography is
    that the two bars TRADE places; a trade with one participant is just losing
    the nav.

    So the condition is now the bar's own report of itself, and the route no
    longer comes into it. That also answers the other half of the same report —
    "other pages still doesnt hide the bottom nav" — correctly and by
    construction rather than by adding route names: any page that grows a real
    docked ad bar gets the choreography, and any page without one keeps its nav
    exactly where it is. Two facts that used to be derived separately are now
    one fact, read from one place.
  */
  /*
    🔴 2026-11-27 (owner): "the bottom NAV should hide on scrolling down just like it does on as network global bottom
    ad slot." It now steps aside on EVERY scroll down — not only when a docked ad bar is there to take its place — and
    comes back on the first scroll up. When an ad bar IS docked, the two still trade places exactly as before (the bar
    reads the same scroll direction).
  */
  const hideForScroll = scrollDir === "down" || creationScreen;

  /*
    The tap answers at once (owner, 2026-10-17: "the history page still doesn't have a stripe loader
    that shows when the tap haven't responded"). loading.tsx only paints once Next has the route's
    boundary; until then a tap looked dead. The stripe starts on the tap itself and ends when the
    new path is live. Local to the nav: no history patching, no global listener.
  */
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  useEffect(() => setPendingHref(null), [pathname]);
  useEffect(() => {
    if (!pendingHref) return;
    const t = window.setTimeout(() => setPendingHref(null), NAV_PENDING_MAX_MS);
    return () => window.clearTimeout(t);
  }, [pendingHref]);
  const go = (href: string) => {
    if (href.split("?")[0] !== pathname) setPendingHref(href);
  };
  /*
    The tap's squish (liquid glass, owner 2026-11-01: "on tap, add a brief squish (scale 1.15 × 0.9) … no JS animation
    loop"). One attribute restarts a CSS keyframe on the lens; the lens clears it when the keyframe ends.
  */
  const lensRef = useRef<HTMLSpanElement | null>(null);
  const squish = () => {
    const lens = lensRef.current;
    if (!lens) return;
    lens.removeAttribute("data-squish");
    void lens.offsetWidth; // restart the keyframe on a second quick tap
    lens.setAttribute("data-squish", "");
  };
  const tap = (href: string) => {
    squish();
    go(href);
  };
  /*
    HOME ON HOME → BACK TO THE TOP (owner, 2026-11-01: "the Home (Download) / landing (Home) button should take the user
    to the top section when they click it while on the same page"). A Link to the page you're on doesn't scroll; this
    does, smoothly unless the device asks for reduced motion.
  */
  const toTop = () => {
    let smooth = true;
    try {
      smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      /* old browsers: smooth */
    }
    window.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
  };

  /*
    🔴 THE TAP MOVES THE LENS AT ONCE (owner, 2026-10-31: "navigation should feel smooth and fast like it is in the
    reference design"). The URL changes only when the next page is ready; waiting for it would leave the lens behind
    the finger. While a tab's page is on its way (`pendingHref`), that tab is already the active one — the lens springs
    to it and its colour turns on the tap. The pending state clears on arrival (or its timeout), so it can never stick.
  */
  const tabHrefs = [handle ? "/downloads" : "/", handle ? "/home" : "/feed", "/history", "/messages"];
  const pendingTab = pendingHref ? tabHrefs.indexOf(pendingHref.split("?")[0] ?? "") : -1;
  const routeActive = [
    pathname === "/downloads" || (!handle && pathname === "/"),
    // the Feed tab for a member (/home) and for a guest (/feed) — owner, 2026-12-01
    pathname === "/home" || pathname.startsWith("/feed") || pathname.startsWith("/reels"),
    pathname.startsWith("/history"),
    pathname.startsWith("/messages"),
  ];
  const tabActive = (i: number) => (pendingTab >= 0 ? i === pendingTab : routeActive[i] === true);
  const homeActive = tabActive(0);
  const secondActive = tabActive(1);
  const historyActive = tabActive(2);
  const chatsActive = tabActive(3);
  // the lens sits under the current tab; -1 (Profile, any other page) hides it
  const lensAt = pendingTab >= 0 ? pendingTab : routeActive.indexOf(true);

  /*
    Press & drag on the glass (nav-drag.ts) — imported only when the browser is idle after load, so it never weighs on
    a cold entry or the LCP. Until then (and without it) a tap is the tab's own link, exactly as before.
  */
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    let off: (() => void) | undefined;
    let dead = false;
    const load = () =>
      void import("@/features/app-shell/nav-drag").then(
        (m) => {
          if (!dead) off = m.attachNavDrag(el);
        },
        () => undefined,
      );
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const start = () => (idle ? idle(load, { timeout: 4000 }) : window.setTimeout(load, 1500));
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      dead = true;
      window.removeEventListener("load", start);
      off?.();
    };
  }, []);

  return (
    <>
    {pendingHref ? <NavPendingStripe /> : null}
    {/* No fade behind the bar (owner, 2026-10-19, with a screenshot: "remove the white shadow background") — the
        2026-10-18 white-to-transparent fade is gone; the floating pill sits straight on the page. */}
    {/*
      The floating wrapper: inset 14 px from both edges, centred, capped at
      560 px, `--frenz-nav-gap` above the bottom. `pointer-events-none` on the
      wrapper and `auto` on the pill, so the strip of page beside and under the
      pill stays tappable.

      🔴 Hidden by TRANSFORM, never by unmounting or by height — it keeps
      publishing --frenz-bottomnav-h either way, so the docked ad bar can trade
      places with it against a stable number. The travel is the pill's own
      height plus its gap, so it leaves the screen completely.
    */}
    <div
      ref={wrapRef}
      // off-screen on a creation screen: out of the tab order too
      inert={creationScreen || undefined}
      className={cn(
        "frenz-mobile-nav-wrap pointer-events-none fixed inset-x-0 bottom-[var(--frenz-nav-gap)] z-40 mx-auto flex w-[calc(100%-1.25rem)] max-w-[560px] items-center gap-1.5 min-[380px]:w-[calc(100%-1.5rem)] min-[380px]:gap-2.5 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] lg:hidden motion-reduce:transition-none",
        hideForScroll && "translate-y-[calc(100%+var(--frenz-nav-gap)+0.5rem)]",
      )}
    >
      <nav
        ref={navRef}
        aria-label="Primary"
        /*
          🔴 IMMERSIVE SURFACES (/reels) get the same pill in DARK glass whatever
          the theme, with the inactive glyphs and labels re-tinted white — the
          video runs to the physical edges and the pill floats over it, the way
          TikTok and Instagram draw it. Re-pointing `text-foreground` at the
          descendants (rather than threading an `immersive` prop through every
          NavTab) keeps the treatment in one place; the ACTIVE tab keeps the
          brand blue, which reads on dark glass.

          The pill sits at most `--frenz-nav-clearance` from the bottom, which is
          below the reel scrubber (REEL_PROGRESS_BOTTOM in reel-viewer.tsx,
          4.75rem + the inset) — the two numbers are still a pair; move one and
          check the other.
        */
        className={cn(
          // solid white, not glass (owner, 2026-11-27) — `liquid-glass-bar` keeps only the capsule shape and the press
          // 2026-12-01 (owner): PURE WHITE with the landing cubes' skin and corners (globals.css .fz-soft-nav = .fz-cube's hairline + lift,
          // radius 22 px) — still opaque, so the ink never changes
          "frenz-nav-solid fz-soft-nav liquid-glass-bar frenz-ui pointer-events-auto relative flex h-[var(--frenz-nav-height)] min-w-0 flex-1 items-center gap-0.5 rounded-[22px] bg-white p-1.5 dark:bg-card",
          immersive && "liquid-glass--dark frenz-nav-glass--immersive [&_.nav-ink]:!text-white/85",
        )}
        style={{ touchAction: "pan-y", ["--i" as string]: Math.max(lensAt, 0) }}
      >
        <span aria-hidden ref={lensRef} className="frenz-nav-lens liquid-glass-lens" data-off={lensAt < 0 || undefined} onAnimationEnd={(e) => e.currentTarget.removeAttribute("data-squish")} />
        {/*
          🔴 ONE EXPERIENCE (owner, 2026-10-09: "remove the full bleed features … let
          there be only one experience which is the Download experience … the former
          full bleed bottom NAV should not be used anywhere"). One tab set, chosen only
          by whether someone is signed in:
            member  Home (/downloads) · Feed (/home, the complete feed) · History · Chats · Profile
            guest   Home (/) · Feed (/feed, view only — any tap asks to sign in) · History · Chats · Profile
          Every tab carries its label (owner: "add description to the landing bottom NAVs").
        */}
        {memberSet !== "guest" ? (
          <NavTab label="Home" href="/downloads" only={memberSet === "both" ? "member" : undefined} icon={HomeIcon} activeIcon={HomeIcon} active={homeActive} prefetch={memberSet === "member" ? undefined : false} onWarm={router.prefetch} onGo={tap} onHere={pathname === "/downloads" ? toTop : undefined} />
        ) : null}
        {memberSet !== "member" ? (
        <NavTab
          only={memberSet === "both" ? "guest" : undefined}
          label="Home"
          href="/"
          /* A member's "/" is a 307 to /downloads, and a followed redirect
             is a full HTML render (measured 2026-10-05). Until the handle
             is known, a member's Home tab does not prefetch "/" at all —
             same guard as the header logo. */
          prefetch={handle || !hasAuthCookie() ? undefined : false}
          icon={HomeIcon}
          activeIcon={HomeIcon}
          active={homeActive}
          onWarm={router.prefetch} onGo={tap}
          onHere={pathname === "/" ? toTop : undefined}
        />
        ) : null}
        {memberSet !== "guest" ? (
          /* The complete feed (posts and videos) lives at /home; the Feed tab is its door. */
          <NavTab
            only={memberSet === "both" ? "member" : undefined}
            label="Feed"
            href="/home"
            icon={FeedIcon}
            activeIcon={FeedIcon}
            active={secondActive}
            prefetch={false}
            onWarm={router.prefetch} onGo={tap}
          />
        ) : null}
        {memberSet !== "member" ? (
          /* Feed in Friends' place on the landing (owner, 2026-12-01: "replace the friends button on the landing page bottom NAV with the
             feed button … open to an anonymous user but can't interact") — a guest watches /feed; any tap opens the sign-in modal. */
          <NavTab only={memberSet === "both" ? "guest" : undefined} label="Feed" href="/feed" icon={FeedIcon} activeIcon={FeedIcon} active={secondActive} prefetch={false} onWarm={router.prefetch} onGo={tap} />
        ) : null}
        <NavTab label="History" href="/history" icon={HistoryIcon} activeIcon={HistoryIcon} active={historyActive} prefetch={false} onWarm={router.prefetch} onGo={tap} />
        {/* Chats for everyone (owner, 2026-10-16: Support → Chats on the landing too). A guest sees an empty
            inbox and a sign-in modal (features/social/guest-chat.tsx); Support stays in the menu. */}
        <NavTab label="Chats" href="/messages" icon={ChatsIcon} activeIcon={ChatsIcon} active={chatsActive} badge={handle ? unread : 0} prefetch={false} onWarm={router.prefetch} onGo={tap} />

      </nav>
      {/* Profile — the round button beside the bar, in the SAME clear glass as the bar (owner, 2026-10-31: "remove the
          purple background from the profile button on the bottom NAV") — no gradient frame, no violet drop. */}
      <Link
        href={profileHref}
        prefetch={false}
        onPointerDown={() => router.prefetch(profileHref)}
        onClick={() => {
          haptic("light");
          playSound("tap");
          go(profileHref);
        }}
        aria-label="Profile"
        aria-current={profileActive ? "page" : undefined}
        className={cn(
          // the same pure white, skin and 22 px corner as the bar (owner, 2026-12-01)
          "frenz-nav-solid fz-soft-nav liquid-glass-circle pointer-events-auto relative flex h-[58px] w-[58px] shrink-0 self-center rounded-[22px] bg-white dark:bg-card min-[380px]:h-[66px] min-[380px]:w-[66px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frenz-violet focus-visible:ring-offset-2",
          // the bar's Reels rule on this button too (owner, 2026-11-01: it "was exempt from the bottom NAV blur ban") —
          // the same dark glass with no live blur over the playing reel
          immersive && "liquid-glass--dark frenz-nav-glass--immersive",
          profileActive && "ring-[3px] ring-frenz-violet/25",
        )}
      >
        <PressIcon active={profileActive} className="flex flex-1">
          {/* the glass is the button itself — the face inside is clear (owner, 2026-10-31) */}
          <span className="flex flex-1 items-center justify-center overflow-hidden rounded-[16px]">
            {/*
              🔴 NO PROFILE PICTURE HERE (owner, 2026-10-31: "remove users profile picture from the profile button … so
              it makes the pages lighter" — on every page with the bar). The photo was a network image on every page
              and waited on /api/me. A member gets the profile glyph (a person in a ring — their profile, not the
              landing's guest figure); a guest keeps the solid person.
            */}
            {handle ? (
              <MemberGlyph />
            ) : (
              <FrenzPersonSolid className="h-[30px] w-[30px] text-[#5B3FE6] dark:text-white [.frenz-nav-on-dark_&]:text-white" />
            )}
          </span>
        </PressIcon>
      </Link>
    </div>
    </>
  );
}

/**
 * The signed-in member's profile glyph (owner, 2026-10-31: "don't use persons icon that has a white circle, use
 * something more better"): a filled head and shoulders in the brand gradient — no ring around it, and not the guest's
 * plain solid figure. Inline SVG: no icon library, nothing fetched.
 */
function MemberGlyph() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden className="frenz-member-glyph">
      <defs>
        <linearGradient id="frenz-member-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5B5BF0" />
          <stop offset="0.55" stopColor="#7B5CF0" />
          <stop offset="1" stopColor="#B86CF2" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="7.6" r="4.1" fill="url(#frenz-member-g)" />
      <path d="M3.6 20.2c.5-4.3 4-7 8.4-7s7.9 2.7 8.4 7a.9.9 0 0 1-.9 1H4.5a.9.9 0 0 1-.9-1Z" fill="url(#frenz-member-g)" />
    </svg>
  );
}

/**
 * Active state, corrected (owner: "too far up — make it an inline icon
 * color change just like facebook and snapchat nav hover so it looks
 * matured"): the raised gradient-circle-with-glow-halo this used to be is
 * gone. Active now reads purely as a color change (outline → solid glyph,
 * muted gray → brand blue) with only a couple of pixels of lift — "inline,
 * or a bit above the nav container line," never a floating badge. Same
 * spring-animated micro-lift + PressIcon's tap scale either way, so the
 * motion still feels alive even though there's no more halo.
 */
/*
  🔴 CSS, not framer-motion (owner, 2026-08-25: "remove navigation motion
  bottlenecks … bottom navigation must feel instant and native").

  This was a `motion.span` running a spring for a TWO-PIXEL lift. Measured
  before the change: framer's core is 39.3 kB gzipped in one chunk, and this
  component — mounted in `(app)/layout`, i.e. on the critical path of every
  signed-in navigation — was one of only three things in the shell importing
  it. A JS animation library evaluating a spring on every tab tap, for 2px, is
  precisely the "simple effect" §3 says belongs in CSS.

  A cubic-bezier over 2px is visually indistinguishable from a spring, and the
  active state now updates in the same frame as the tap instead of after a JS
  animation is scheduled.

  `motion-reduce:transition-none` keeps the accessibility behaviour the framer
  version had via `useReducedMotion` — the lift becomes instant rather than
  animated, which is what the setting asks for.

  NO `will-change` here, deliberately: §3 says not to add it without profiling
  evidence, and this codebase already has a scar from it — a permanent
  `will-change: transform` establishes a CONTAINING BLOCK for `position: fixed`
  descendants, which is documented at length on the page-transition classes in
  globals.css. A 2px transform does not need the hint.
*/
function NavLift({ children }: { active?: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        "relative flex h-6 w-6 items-center justify-center",
      )}
    >
      {children}
    </span>
  );
}

function NavTab({
  only,
  label,
  href,
  icon: Icon,
  activeIcon: ActiveIcon,
  active,
  badge = 0,
  onWarm,
  onGo,
  onHere,
  prefetch,
}: {
  /** Shown only for a member / a guest while the member check is pending (html.frenz-member decides). */
  only?: "member" | "guest";
  label: string;
  href: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number | string }>;
  activeIcon: ComponentType<{ className?: string; strokeWidth?: number | string }>;
  active: boolean;
  badge?: number;
  onWarm?: (href: string) => void;
  /** The tap itself: the nav shows its pending stripe until the new path is live. */
  onGo?: (href: string) => void;
  /** Set only while this tab's page is the one on screen: the tap runs this (e.g. back to the top) instead of navigating. */
  onHere?: () => void;
  /** Passed to the Link; `false` suppresses the viewport prefetch. */
  prefetch?: boolean;
}) {
  const Glyph = active ? ActiveIcon : Icon;
  return (
    <Link
      href={href}
      prefetch={prefetch}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      onPointerDown={() => onWarm?.(href)}
      onClick={(e) => {
        haptic("light");
        playSound("tap");
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (onHere) {
          e.preventDefault();
          onHere();
          return;
        }
        onGo?.(href);
      }}
      className={cn(TAB_CLASS, only === "member" && "frenz-only-member", only === "guest" && "frenz-only-guest")}
    >
      <NavLift active={active}>
        <PressIcon active={active} className="relative">
          {/*
            🔴 THE BLUE HALO IS GONE (owner, 2026-08-30: "the bottom nav still
            glows, especially when the page just open").

            This was a `from-blue-500/60 to-violet-500/60 blur-md` disc pulsing
            behind the glyph on the `attract-loop` cycle — whose first beat lands
            about two seconds after mount, which is precisely why it read as
            "when the page just opens". Removing the active glyph's drop-shadow
            earlier the same day left this one behind, so the bar still glowed.

            The `attract-loop` pulse on the glyph went too (2026-10-09: "avoid
            … bouncing icons"): a 15 s loop that never stopped while the Feed tab
            was inactive, on a bar that is on screen on every page.
          */}
          <Glyph strokeWidth={2.2} className={cn("h-[22px] w-[22px] transition-colors", active ? GLYPH_ACTIVE : GLYPH_INACTIVE)} />
          {badge > 0 ? (
            <span className="absolute -right-3.5 -top-2.5 flex h-[19px] min-w-[19px] items-center justify-center rounded-full border-2 border-frenz-card bg-frenz-magenta px-1 text-[10px] font-extrabold leading-none text-white">
              {badge > 99 ? "99+" : badge}
            </span>
          ) : null}
        </PressIcon>
      </NavLift>
      <NavLabel active={active}>{label}</NavLabel>
    </Link>
  );
}

/** The tab's description under its glyph (owner, 2026-10-09: "add description to the landing bottom NAVs"). */
function NavLabel({ active, children }: { active: boolean; children: ReactNode }) {
  return <span className={cn("text-[11px] leading-none min-[380px]:text-xs", active ? "font-bold" : "font-semibold", active ? GLYPH_ACTIVE : GLYPH_INACTIVE)}>{children}</span>;
}

/** A tap that never resolves (offline, a refused route) stops showing as pending after this. */
const NAV_PENDING_MAX_MS = 10_000;

/** The same stripe as loading.tsx (LoadingStripe), at the very top, the instant a tab is tapped. */
function NavPendingStripe() {
  return (
    <div role="status" aria-label="Opening" className="pointer-events-none fixed inset-x-0 top-0 z-[70] overflow-hidden bg-primary/10" style={{ height: "2px", marginTop: "var(--frenz-safe-top)" }}>
      <div className="frenz-loader-bar h-full w-2/5 bg-gradient-to-r from-blue-500 via-violet-500 to-fuchsia-500" />
    </div>
  );
}
