"use client";

import { IoAdd, IoCloudUploadOutline, IoPersonAddOutline, IoSearchOutline } from "react-icons/io5";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { PressIcon } from "@/components/motion/press-icon";
import { IconTile } from "@/components/icons/icon-tile";
import { FEED_HEADER_CIRCLE } from "@/features/ui/floating-glass";
import { ThemeToggle } from "@/components/theme-toggle";
import { NotificationBell } from "@/features/app-shell/notification-bell";
import { InstallHeaderCta } from "@/features/pwa/install-button";
import { setTopbarHidden } from "@/features/app-shell/topbar-visibility";
import { isSlowConnection } from "@/lib/pwa/use-network-status";
import { useTopbarCenter } from "@/features/app-shell/topbar-slot";
import { useCoverScrolled } from "@/features/app-shell/use-cover-scrolled";
import { useEntitlements } from "@/features/auth/use-entitlements";
import { UserMenu } from "@/features/auth/user-menu";
import { STUDIO_SHEET_ID } from "@/features/more-from-studio/sheet-id";
import { haptic } from "@/lib/motion/haptics";
import { playSound } from "@/lib/notifications/sound-fx";
import { useTopAdPresent } from "@/lib/dom/top-ad-present";
import { useScrollDirection } from "@/lib/dom/use-scroll-direction";
import { cn } from "@/lib/utils";
import { TapPending } from "@/features/wallet/tap-pending";

// 2026-10-27: the Create sheet (framer-motion) is fetched on the first press — warmed on pointer-down — instead of
// riding in the first load of every signed-in route. It stays mounted after that so its exit animation still plays.
const loadCreateSheet = () => import("@/features/create/create-action-sheet");
const CreateActionSheet = dynamic(() => loadCreateSheet().then((m) => m.CreateActionSheet), { ssr: false });

export function AppTopbar() {
  const router = useRouter();
  const pathname = usePathname();
  /*
    `handle` is the "can this visitor post" signal: members get Create, guests
    do not (owner, 2026-08-18). Since the Full Bleed merge (2026-10-09) there is
    no mode to consult.
  */
  const { handle } = useEntitlements();
  /*
    🔴 THIS BAR STANDS DOWN ON /search, BELOW `lg` (owner, 2026-08-24: "on the
    search page the search icon shouldnt be there, only the search placeholder
    that is supposed to be at the top header where the search icon is, remove
    the search icon on the search page").

    On that route this bar held a magnifier that opened the page you were
    already on, above a search field doing the same job — a whole header row
    of duplicate affordance. Rather than delete the icon and leave an empty
    bar behind it, the SEARCH PAGE takes the row: it renders the field where
    the magnifier was and the bell where the bell was (see
    features/search/search-experience.tsx). Same one-condition mechanism
    `/messages` already uses to own its own top chrome.

    Below, `searchActive` also removes this bar's own notification bell and
    both of its search entry points, so nothing is ever mounted twice and the
    desktop layout (where this bar returns at `lg`) keeps no redundant
    magnifier either.
  */
  // /explore is the same Discover screen since 2026-10-27 (its own title, bell and field), so it hides this bar too
  const searchActive = pathname === "/search" || pathname.startsWith("/search?") || pathname === "/explore";
  const [q, setQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [createUsed, setCreateUsed] = useState(false);
  // The owner's Messages mockup starts straight at the big "Messages" title —
  // no global topbar above it on mobile. That page carries its own header
  // (compose + tools circles), so the topbar hides there below lg; every
  // other route keeps it. Thread pages already cover it with their own
  // full-screen overlay, so only the index needs this.
  const onMessagesIndex = pathname === "/messages";
  // The add-friends icon used to live in the far-left cluster before the
  // plus button took its slot (owner, 2026-08-16 — see that comment below).
  // Owner, 2026-08-17: "put the add friend button we remove from the feed
  // top header earlier and put it on the friends page top header at the
  // right side close to the notification icon" — it's back, but scoped to
  // ONLY the /friends hub itself (not its sub-pages like /friends/discover,
  // which is literally where this button navigates TO — showing it there
  // too would be a link to the page you're already on).
  /*
    🔴 NO CREATE BUTTON ON /feed, FOR EVERYONE (owner, 2026-08-18: "the reels
    buttons should be place at the top header of the feed page... in place
    of the plus sign thats not there", then, once the bottom nav was made
    Feed-not-Reels on every marketing page: "no plus button, reels at the top
    header"). Reels itself ended up living inline next to For You/Following
    in the center slot (see FeedTopbarTabs' `showReelsLink`), tight against
    them per a follow-up ask, rather than off in this corner — this flag now
    only suppresses Create here, so /feed never shows an authoring entry
    point regardless of sign-in state.
  */
  const onFeedIndex = pathname === "/feed";
  /*
    🔴 THE FEED'S HEADER IS FLOATING GLASS (owner, 2026-10-23: "change the feed top header to be like the profile
    premium floating glass, so the search, post and notification button become a floating glass button very
    premium and professional, like Instagram"). The Feed tab is /home. The white bar becomes a see-through,
    tap-through strip; each button is the profile's glass circle; the feed scrolls under them.
  */
  // 2026-10-27 (owner): "make all Friends pages' top header use this floating glass button like the feed top header" —
  // the Friends tab and every page under it get the same see-through strip of glass circles
  const onFriendsPages = pathname === "/friends" || pathname.startsWith("/friends/");
  // 2026-10-31 (owner, design/frenz-exclusive-feed.html): every feed page — the Exclusive tab too — has the same header
  const glassBar = pathname === "/home" || pathname === "/exclusive" || onFriendsPages;
  /*
    The full product name in the Downloads header (owner, 2026-08-23: "put the
    text frenzsave with the brand style like it is with the brand text frenz…
    in the top header in the download page close to the search icon").

    Scoped to /downloads rather than shown app-wide, because this bar is shared
    by every signed-in surface and the ones that are a FEED — feed, reels,
    messages — deliberately give their middle slot to their own tabs. Dropping a
    wordmark beside those would compete with the thing the screen is actually
    about. Downloads is the app's front door and the only one of them with an
    empty space next to the search icon.
  */
  const onDownloads = pathname === "/downloads";
  const inputRef = useRef<HTMLInputElement | null>(null);
  // The feed lifts its For You/Following control up here (owner spec) —
  // every other page's search bar is untouched, since only the feed ever
  // populates this slot.
  const center = useTopbarCenter();

  // ⌘K / Ctrl+K focuses search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The topbar stays PINNED on scroll (owner, 2026-08-02: "make the top header
  // fixed even on scroll") — the earlier auto-hide-on-scroll-down is gone. It is
  // `sticky top-0`, so it already rides the top of the scroll container and
  // nothing translates it out of view any more. Broadcast a constant "visible"
  // so any far-away sticky element that keyed off the topbar's hidden state
  // stays put rather than compensating for a hide that never happens.
  /*
    🔴 THE ONE EXCEPTION — the Download page (owner, 2026-10-12: "make the top header in
    the Download page hide so the top banner shows full when scrolling down, and appear
    when scrolling up"). There the sticky top ad sits right under this bar and was half
    covered by it. On /downloads only, on a phone, scrolling DOWN slides the whole bar
    away — a plain strip the height of the safe area stays over the status bar, so
    nothing scrolls under the clock and the ad pins right below it — and scrolling UP
    brings it back. Every other page keeps the 2026-08-02 rule.
    It reuses the app's single scroll-direction store (the bottom nav reads the same
    one), so no listener is added; near the top of the page the bar always shows.
  */
  const scrollDir = useScrollDirection();
  // the cover wash on the Download page's bar shows at the top only (owner, 2026-11-27) — no other route runs this
  useCoverScrolled(pathname === "/downloads");
  // …and only when there IS a banner to make room for (owner 2026-10-12: no ad, e.g. Pro → the bar stays)
  const topAd = useTopAdPresent();
  const slideAway = pathname === "/downloads" && topAd && scrollDir === "down" && !searchActive;
  useEffect(() => {
    setTopbarHidden(slideAway);
  }, [slideAway]);
  useEffect(() => () => setTopbarHidden(false), []);

  /*
    🔴 WARM /search FROM EVERY PAGE THAT OFFERS IT (owner, 2026-08-24: "the
    search landing page should prefetch when any page that has the search
    button opens, to avoid loading, so it opens like the history page").

    This bar IS "any page that has the search button" — it is mounted by
    `(app)/layout.tsx` on every signed-in surface, so one effect here reaches
    downloads, feed, history, home and the rest without touching any of them.
    Exactly the recipe `mobile-nav.tsx` already uses to make its own tabs open
    on the first tap: fire after mount so it never blocks first paint, and skip
    it entirely on data-saver/2G, since this spends bandwidth whether or not
    the visitor ever taps search.

    `app/(app)/search/loading.tsx` is what makes this work at all — a dynamic
    route with no `loading.tsx` has no static Suspense boundary for the router
    to prefetch INTO, which is the trap that made earlier prefetches look like
    no-ops. /search has one, same as /history.
  */
  useEffect(() => {
    if (searchActive || isSlowConnection()) return;
    const id = setTimeout(() => router.prefetch("/search"), 400);
    return () => clearTimeout(id);
  }, [router, searchActive]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    router.push(term ? `/search?q=${encodeURIComponent(term)}` : "/search");
  };

  return (
    <>
    {/* the status-bar strip that stays while the Download page's bar is slid away (zero tall in a browser tab) */}
    {pathname === "/downloads" ? <div aria-hidden data-app-topbar-strip="" className="pointer-events-none fixed inset-x-0 top-0 z-40 h-[var(--frenz-safe-top)] bg-background lg:hidden" /> : null}
    <header
      // repaint-chrome.ts finds the bar by this (the one-frame repaint after Reels unlocks the page)
      data-app-topbar=""
      className={cn(
        // pt safe-area: with viewport-fit=cover the installed app draws under
        // the status bar — the bar pads itself clear of the clock/battery
        // (zero in a normal browser tab, so nothing changes there).
        "sticky top-0 z-30 flex items-center gap-2 px-4 pt-[var(--frenz-safe-top)]",
        "h-[calc(4rem+var(--frenz-safe-top))]",
        // owner, 2026-10-31: "too much space between the [buttons] and the [tabs]" — the glass bar is 56 px on phones, the 48 px circles 4 px from each edge
        glassBar && "max-lg:h-[calc(3.5rem+var(--frenz-safe-top))]",
        // Owner correction (2026-07-13): the top nav must track the SYSTEM
        // theme like every other surface — white in light mode, blending
        // into the app's own dark background in dark mode ("the top edge
        // look full screen") — not a fixed colored gradient wash regardless
        // of theme. Full-width edge-to-edge on every route, including Home
        // (owner correction, same date: the earlier floating rounded card
        // with side margins is gone — "make the top nav width full, and no
        // border radius at the side edges... fix at the top 0"). Solid/opaque
        // `bg-background`, no blur (owner correction, same date: "make the
        // top nav background pure white and not blured transparent" — the
        // previous `bg-background/60 backdrop-blur-xl` frosted-glass look let
        // scrolled content show through instead of a clean solid bar).
        // 🔴 Stays `bg-background` (white) even on a canvas-grounded page such as
        // /downloads — owner, 2026-08-11: "let the download page top header and
        // safe area be white". A hook class briefly lived here so a `:has()` rule
        // could retint the bar; it and the rule are gone. See globals.css.
        // 🔴 PURPLE WASH REMOVED ENTIRELY (owner, 2026-08-16: "remove the top
        // purple gradient on the download page entirely" — after several
        // rounds of retuning it, not a request for another adjustment). Plain
        // `bg-background`, matching every other page's header. Do not re-add
        // a gradient here without a fresh, explicit ask — this exact feature
        // was built, reshaped twice for seam/intensity issues, and then
        // explicitly removed in one conversation.
        /* The glass bar is FIXED on phones (owner, 2026-10-28: "the floating buttons on the feed page sometimes swipe away
           instead of sticking"). Sticky rides the document, so iOS's elastic overscroll and momentum dragged the floating
           circles with the page; fixed holds them to the screen. The spacer after this header keeps the layout's 4rem. */
        /*
          🔴 `max-lg:!fixed`, NOT `max-lg:fixed` (owner, 2026-10-31: "the feed and friends page now shows the gap on every
          navigation"). The app loads TWO stylesheets: the full one (app.css) and, after any visit to a marketing-group
          page — History in the bottom nav, the AI pages, support — the entry sheet (entry.css). The entry sheet has
          `.sticky` but no `max-lg:` rules at all, and both rules weigh the same, so when it arrived AFTER app.css its
          `.sticky` beat `max-lg:fixed`: the header fell back into the page on top of its own spacer — a header-tall
          white gap above the feed / Friends. Reproduced locally: Friends → History → Friends turned the header sticky.
          `!important` makes the phone position independent of which sheet loads last.
        */
        glassBar ? "pointer-events-none border-b border-transparent bg-transparent max-lg:!fixed max-lg:inset-x-0 lg:pointer-events-auto lg:border-border/20 lg:bg-background" : "border-b border-border/20 bg-background",
        // the Download page's slide-away (see above): transform only — no layout shift, GPU-cheap
        "transition-transform duration-300 ease-out motion-reduce:transition-none lg:translate-y-0",
        slideAway && "-translate-y-full",
        (onMessagesIndex || searchActive) && "hidden lg:flex",
      )}
    >
      {/* Far-left: search + create — kept apart from the action cluster so
          the right side never gets crowded. */}
      <div className={cn("flex shrink-0 items-center", onDownloads ? "gap-1 sm:gap-2" : "gap-2")}>
        {/* Mobile search entry (the search box is tablet+ only) — never on
            /search itself, which renders the real field in this row instead. */}
        {searchActive ? null : (
        <PressIcon className="relative sm:hidden">
          <Link
            href="/search"
            aria-label="Search"
            aria-current={searchActive ? "page" : undefined}
            onPointerEnter={() => router.prefetch("/search")}
            onPointerDown={() => router.prefetch("/search")}
            onClick={() => {
              haptic("light");
              playSound("tap");
            }}
            className={cn("flex h-11 items-center justify-center", onDownloads ? "w-10 sm:w-11" : "w-11", glassBar && FEED_HEADER_CIRCLE)}
          >
            <IconTile>
              <IoSearchOutline className="h-[26px] w-[26px]" />
            </IconTile>
          </Link>
        </PressIcon>
        )}
        {/*
          The wordmark, in the same `text-gradient` the `Frenz` lockup uses
          (components/brand/frenz-logo.tsx), so it reads as one brand rather
          than a second treatment of the same name. Text only — no mark: the
          logo is already the app icon this screen was launched from, and
          repeating it here would announce the brand twice in one bar.
        */}
        {onDownloads ? (
          <Link
            href="/downloads"
            // a thin black edge on the gradient wordmark so it reads over the hero (owner, 2026-11-28) — globals.css .frenz-wordmark-edge
            className="frenz-wordmark-edge font-brand text-gradient shrink-0 text-[15px] font-bold sm:text-[17px]"
          >
            Frenzsave
          </Link>
        ) : null}
        {/*
          🔴 CREATE, MOVED HERE FROM THE BOTTOM NAV (owner, 2026-08-16: "move
          the + button to top just like [Facebook/Instagram] style, don't
          make the plus button round, make it professional"), then swapped
          into the ADD-FRIENDS slot (owner, same day: "remove the add friend
          button from the top header in feed and move the plus button to
          where the add friend button was"). `SuggestionsLauncher` is gone
          from this bar entirely — this is the last icon in the cluster now,
          exactly where it stood.

          `lg:hidden` matches exactly where the bottom nav (and the "+" that
          used to live in it) is shown — the desktop sidebar has no Create
          entry of its own, so the pre-existing desktop icon further down
          this bar stays as the wide-screen entry point. Mode-gated the same
          way the old bottom-nav button was. Since the Full Bleed merge
          (2026-10-09) every member has Create; a guest does not.
        */}
        {/* Empty on /feed — Reels lives inline next to For You/Following in the
            center slot now (see FeedTopbarTabs), not off in this corner. */}
        {/* not on /downloads (owner 2026-10-12: "remove the plus button from the Download page top header") */}
        {!onFeedIndex && !!handle && pathname !== "/downloads" ? (
          <PressIcon className="lg:hidden">
            <button
              type="button"
              onPointerDown={() => void loadCreateSheet().catch(() => {})}
              onClick={() => {
                haptic("selection");
                playSound("tap");
                setCreateUsed(true);
                setCreateOpen(true);
              }}
              aria-label="Create"
              aria-haspopup="dialog"
              aria-expanded={createOpen}
              /*
                🔴 CORRECTED — NO BACKGROUND AT ALL (owner, 2026-08-17, after
                the gradient-tile attempt directly below: "i didnt say give it
                a blue background, i meant a black plus icon alone that is 3d
                with dark contrast and bolder like the bottom nav icon... i
                said remove the border so only the icon stays darker, more 3d
                and bolder"). The gradient tile was solving a problem the
                owner never described — a filled box, when a bare, bolder
                GLYPH was what was asked for both times. `mobile-nav.tsx`'s
                own bottom-nav icons are exactly this recipe: no background,
                `text-foreground` (the darkest token, not a brand tint), a
                `drop-shadow` filter for the "3d" lift, and — the actual
                boldness lever for an Ionicon, which has no useful
                `strokeWidth` — the FILLED glyph (`IoAdd`) instead of the
                outline one every other icon in this bar uses, so it reads as
                visually heavier without a box around it.
              */
              className={cn("flex h-11 w-11 items-center justify-center text-foreground transition active:scale-95", glassBar && FEED_HEADER_CIRCLE)}
            >
              <IoAdd className="h-7 w-7 [filter:drop-shadow(0_3px_5px_rgba(2,6,23,0.35))]" />
            </button>
          </PressIcon>
        ) : null}
      </div>

      {center ? (
        <>
          {/* A page-owned center slot (currently just the feed's tabs)
              replaces the search bar/spacer entirely — centered in the
              middle of the bar at every width. */}
          <div className="pointer-events-auto flex flex-1 items-center justify-center">{center}</div>
          {/* Desktop search fallback — the inline pill is off-screen while the
              slot is active, so ⌘K/search still needs a reachable entry point. */}
          {searchActive ? null : (
          <PressIcon className="hidden sm:inline-flex">
            <Link
            href="/search"
            aria-label="Search"
            aria-current={searchActive ? "page" : undefined}
            onPointerEnter={() => router.prefetch("/search")}
            onPointerDown={() => router.prefetch("/search")}
            onClick={() => {
              haptic("light");
              playSound("tap");
            }}
            className="flex h-11 w-11 items-center justify-center"
          >
              <IconTile>
                <IoSearchOutline className="h-[26px] w-[26px]" />
              </IconTile>
            </Link>
          </PressIcon>
          )}
        </>
      ) : (
        <>
          {/* Search — pill, Instagram/Snapchat style (desktop, fills the middle).
              On /search the page owns the field, so this becomes a bare spacer:
              the right cluster still reaches the far edge, and there is no
              second search affordance anywhere in the bar. */}
          {searchActive ? <div className="hidden flex-1 sm:block" /> : (
          <form onSubmit={submit} className="relative hidden max-w-xl flex-1 sm:block">
            <IoSearchOutline className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search videos, people, hashtags…"
              aria-label="Search"
              className="h-11 w-full rounded-full bg-secondary/50 pl-11 pr-12 text-sm outline-none ring-1 ring-inset ring-transparent transition focus:bg-background focus:ring-2 focus:ring-primary/40"
            />
            <kbd className="pointer-events-none absolute right-3.5 top-1/2 hidden -translate-y-1/2 rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground md:block">
              ⌘K
            </kbd>
          </form>
          )}

          {/* Mobile spacer — pushes the action cluster to the far right */}
          <div className="flex-1 sm:hidden" />
        </>
      )}

      {/* Right action cluster */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        {/* Create — goes straight to the dedicated Post surface (owner,
            2026-07-16: each create button opens its OWN create page; there is
            no shared composer to re-steer any more). Desktop only: below
            `lg` the plain "+" in the far-left cluster is the one Create
            entry (opening the fuller action sheet) — `hidden lg:inline-flex`
            keeps the two from ever showing at the same time on a tablet.
            Members only, the same as its mobile counterpart. */}
        {!onFeedIndex && !!handle ? (
          <PressIcon className="hidden lg:inline-flex">
            <Link
              href="/create/post"
              onPointerDown={() => router.prefetch("/create/post")}
              aria-label="Create a post"
              title="Create"
              className="inline-flex h-11 w-11 items-center justify-center"
            >
              <IconTile>
                <IoCloudUploadOutline className="h-[26px] w-[26px]" />
              </IconTile>
            </Link>
          </PressIcon>
        ) : null}

        {/*
          🔴 ADD-FRIENDS, BACK — BUT ONLY ON /friends ITSELF (owner,
          2026-08-17). Bare glyph, no box/ring — the same recipe as the plus
          button above (`text-foreground` + drop-shadow filter + the filled
          Ionicon variant for boldness, since Ionicons have no useful
          `strokeWidth`), per the owner's explicit "make the icon as dark and
          3d as the other icon on the top header". Same `lg:hidden` scope as
          the notification bell it sits beside — desktop already has the
          full-page discovery UI inline on this route.
        */}
        {/* members only: a guest's /friends is locked behind sign-in (owner, 2026-10-16) */}
        {/* 2026-10-27 (owner): also on the Feed, "a floating glass Add friends button next to the notification button" — the
            same glass circle as its neighbours there; on every Friends page but the one it opens */}
        {(onFriendsPages || pathname === "/home" || pathname === "/exclusive") && pathname !== "/friends/discover" && !!handle ? (
          <PressIcon className="lg:hidden">
            <Link
              href="/friends/discover"
              // owner, 2026-10-28: "the add friends button should prefetch and warm so it opens instantly" — the WHOLE page
              // (it has a loading.tsx, so the default prefetch stopped at the skeleton); the router keeps it 6 h
              prefetch
              onPointerEnter={() => router.prefetch("/friends/discover")}
              onPointerDown={() => router.prefetch("/friends/discover")}
              onClick={() => {
                haptic("light");
                playSound("tap");
              }}
              aria-label="Add friends"
              title="Add friends"
              className={cn("flex h-11 w-11 items-center justify-center text-foreground transition active:scale-95", glassBar && FEED_HEADER_CIRCLE)}
            >
              <IconTile>
                <TapPending size={18}>
                  <IoPersonAddOutline className="h-[26px] w-[26px]" />
                </TapPending>
              </IconTile>
            </Link>
          </PressIcon>
        ) : null}

        {/* Notifications — mobile/tablet only (large screens use the sidebar
            Notifications item, so the top-right stays uncluttered). The
            mockup's other right-side circle (two-people) is the feed's own
            Following segment, rendered by FeedTopbarTabs in the center slot
            — adding a separate Friends icon here duplicated it and pushed
            this bell off-screen.

            🔴 NOT on /search: this bar is `display:none` below `lg` there, but
            a hidden element is still MOUNTED, and the search page renders its
            own bell in the row it took over. Two NotificationBells would mean
            two PWA app-icon badge writers for one count. Rendered, not hidden,
            is the distinction that matters. */}
        {/*
          🔴 THE STREAK MOVED HERE FROM THE HERO (owner, 2026-09-08, with a
          marked-up screenshot: "Streak in Header (Compact) — clean, compact and
          always visible without taking focus from the main action").

          It sat on the hero's Fast/Secure/Private row, directly under the
          headline — the most valuable space on the page, which belongs to the
          thing the page is for. Here it is visible on every route and competing
          with none of them. It renders nothing when there is no streak.
        */}
        {/* 🔴 2026-10-09 (owner): the streak left the headers for the chat page — a flame beside each chat with a 2+ day streak (features/social/chat-streak.tsx). */}

        {/*
          ── THE INSTALL CTA, ON /downloads (owner, 2026-09-13) ─────────────────

          "It's supposed to have the install CTA at the top header like the
          browser landing page." The landing's `SiteHeader` carries
          `InstallHeaderCta` (icon + "Install Frenz" + button); the signed-in
          download page renders under THIS bar, which had none, so its hero
          kept the old banner under the paste box. The banner is off there now
          and the same CTA sits here — on that route only, where the bar has
          the room and the page has the reason. It renders nothing once the
          app is installed or running standalone, so it can never be a dead
          control, and it hides while the search field has the row.
        */}
        {/* one row at every phone width (owner, 2026-10-25: "arrange and organise both buttons"): Install, then three equal 44 px icons — My ads, Studio (was Wallet, 2026-12-11), the bell */}
        {pathname === "/downloads" && !searchActive ? <InstallHeaderCta className="h-9 px-3 text-[13px] max-[374px]:hidden sm:px-3.5" label="Install" glass /> : null}
        {/* No Earn or Add friend in the top bar on /downloads (owner, 2026-10-16); Friends is in the bottom nav. */}
        {/* The ad button left this bar for the row under the paste box, beside "More from Frenz Studio" (owner, 2026-11-29). */}

        {/*
          The Apps Studio door, where the wallet button was (owner, 2026-12-11: "replace studio button and slot with the
          wallet button, and take the studio button upwards where the wallet was") — the wallet is now the first cube under
          the paste box (features/downloads/wallet-cube.tsx). It opens the Studio sheet the page renders (the browser's own
          popover, features/more-from-studio/studio-more.tsx); no popover support = no button, never a dead one.
        */}
        {pathname === "/downloads" && !searchActive ? (
          <button
            type="button"
            popoverTarget={STUDIO_SHEET_ID}
            data-studio-trigger=""
            data-track="studio_more_opened"
            aria-label="Apps Studio"
            className="inline-flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-full outline-none transition active:scale-90 focus-visible:ring-2 focus-visible:ring-frenz-blue motion-reduce:transition-none [.no-popover_&]:hidden"
          >
            <IconTile>
              <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="text-frenz-ink">
                <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" />
                <rect x="13.5" y="3.5" width="7" height="7" rx="1.6" />
                <rect x="3.5" y="13.5" width="7" height="7" rx="1.6" />
                <rect x="13.5" y="13.5" width="7" height="7" rx="1.6" />
              </svg>
            </IconTile>
          </button>
        ) : null}

        <span className={searchActive ? "hidden" : "lg:hidden"}>
          {searchActive ? null : <NotificationBell glass={glassBar} />}
        </span>

        <div className="hidden sm:block">
          <ThemeToggle />
        </div>
        {/* Avatar menu — desktop/tablet; on mobile the Profile tab in the bottom nav covers this */}
        <div className="hidden sm:block">
          <UserMenu />
        </div>
      </div>
      {/* The "+" action sheet (owner's picked mockup) — triggered by the plain
          "+" above. Rendered here rather than in AppOverlays because nothing
          else can open it, so its state has no reason to be global. It
          portals to <body>, so this header's own stacking can't trap it. */}
      {createUsed ? <CreateActionSheet open={createOpen} onClose={() => setCreateOpen(false)} /> : null}
    </header>
    {glassBar ? <div aria-hidden className="h-[calc(3.5rem+var(--frenz-safe-top))] shrink-0 lg:hidden" /> : null}
    </>
  );
}
