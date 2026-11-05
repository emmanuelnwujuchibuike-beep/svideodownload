import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AppContent } from "@/features/app-shell/app-content";
import { DownloadsPage } from "@/features/downloads/downloads-page";
import { DownloadsSkeleton } from "@/features/downloads/downloads-skeleton";
import { getHomeProfile } from "@/lib/social/home";
import { getMultiLinkSettings, publicMultiLinkConfig } from "@/lib/downloads/multi-link";
import { getPlatformStatus } from "@/lib/platform-status-store";
import { createClient, getUserBounded } from "@/lib/supabase/server";
import { CriticalStyles } from "@/features/perf/critical-styles";
import { LateStylesheet } from "@/features/perf/late-stylesheet";
import { CRITICAL_CSS as DOWNLOADS_CSS } from "@/lib/perf/critical/downloads";
import { ServiceNotice } from "@/features/downloads/service-notice";
import { StudioMore } from "@/features/more-from-studio/studio-more";
import { getStudioLinks, visibleStudioLinks } from "@/lib/more-from-studio/links";
import { getLandingSettings } from "@/lib/landing/settings";

export const dynamic = "force-dynamic";

/*
  🔴 REVERSED 2026-08-17 (owner: "the body, header, everything thats gray
  background to white ... i want the history page to be plain white too" —
  confirmed this route, not the separate /history destination, which was
  already white). The paragraph below is why the body was gray in the first
  place; left as a record rather than deleted. The top bar was ALREADY white
  before this change (the note's own point), so removing `canvas` from
  `<AppContent>` below just brings the body up to match it — nothing else
  here needed to move.

  🔴 THE TOP BAR AND SAFE AREA STAY WHITE — deliberately NOT the canvas (owner,
  2026-08-11: "let the download page top header and safe area be white").

  This was briefly built the other way: the bar was retinted to `--frenz-canvas`
  and this route overrode `theme-color` to #EEF0FA so the PWA status strip
  matched it. Both are reverted, and neither should be reintroduced as a
  "consistency" fix — a white bar over a tinted body is the intended
  relationship here, the same way an iOS navigation bar sits above a grouped
  list rather than dissolving into it.

  So the root layout's white `theme-color` is exactly right for this page and
  needs no per-route override, and `AppTopbar` keeps its default `bg-background`.
*/

export const metadata: Metadata = {
  title: "Downloads",
  robots: { index: false, follow: false },
};

/*
  🔴 THE SKELETON NEVER RENDERED, AND THIS IS WHY (owner, 2026-08-10: "i didnt
  see any skeleton loading, i was expecting to see the top header and stripe
  loading on the cold entry of the pwa").

  Adding a shaped `loading.tsx` was necessary and, on its own, useless — because
  of how `loading.tsx` actually works.

  It is a SUSPENSE FALLBACK. Next can only show it if there is something to
  suspend ON. This page component was `async` and did all of its awaiting at the
  TOP LEVEL, so on a cold document request Next had nothing to flush: it held the
  entire HTML response until `auth.getUser()` and three DB reads had finished,
  then sent the finished page. The fallback was never reached, and the visitor
  stared at an empty white document for the whole of it. That is the white screen
  being reported, and it is why `loading.tsx` appeared to do nothing.

  The fix is structural, not cosmetic. This component is now SYNCHRONOUS: it
  returns the shell immediately, so the first bytes — document, CSS, app chrome
  and the skeleton — flush to the browser at once. Every await moves into the
  `<Suspense>`'d child below, which streams in behind it.

  The redirects move with it. A `redirect()` inside a streaming boundary is
  emitted once the boundary resolves rather than before the response starts,
  which is a real and accepted trade: a signed-out visitor now sees the skeleton
  for the instant before being sent to /login, instead of a white screen for the
  same instant. Nothing about the auth DECISION changes — it is still server-side
  and still gates every byte of real content.
*/
export default function Downloads() {
  return (
    <AppContent>
      {/* first paint from CSS in this HTML; the full sheet after hydration (lib/perf/critical-css.ts) */}
      <CriticalStyles name="downloads" css={DOWNLOADS_CSS} />
      <LateStylesheet sheet="app" />
      {/*
        🔴 THE STUDIO TAB ROW IS DELIBERATELY *NOT* HERE.

        It was added on 2026-09-07 ("Let this top nav also be in the signed in
        Download page") and removed on 2026-09-08 ("remove the top nav below the
        top header in the download page"), with a screenshot of this exact bar:
        Home · Frenz AI · Content · Audience sitting under the topbar.

        The reversal is right. On /studio those tabs are the page own
        structure — you are inside Studio and they move you around it. On
        /downloads they were a row of links to somewhere ELSE, stacked directly
        beneath a header that already carries search, streak and notifications:
        two bands of navigation before a single pixel of the thing the visitor
        came for, and the second band pointed away from the page.

        `StudioNav` itself is untouched and still renders in
        app/(app)/studio/layout.tsx, where it belongs. This note stays so the
        next person does not helpfully re-add it.
      */}
      <Suspense fallback={<DownloadsSkeleton />}>
        <DownloadsData />
      </Suspense>
      {/*
        🔴 THE BOTTOM BANNER, WHICH THIS PAGE NEVER HAD (owner, 2026-08-31:
        "the bottom banner doesnt show in the signed in download pages").

        `DeferredAdFurniture` — the thing that mounts TopBannerAd — lives in
        `app/(marketing)/layout.tsx` only. This route is in the (app) group, so
        the bar was never rendered here at all: the landing page and the
        SIGNED-OUT downloader had it, and the signed-in download hub did not.

        Mounted on this PAGE rather than in the (app) layout on purpose. That
        layout is shared with /home, /reels and messaging — surfaces that own
        their own gestures and full-bleed chrome — and giving all of them a
        docked ad bar is a product decision nobody has asked for.
      */}
    </AppContent>
  );
}

async function DownloadsData() {
  const supabase = await createClient();
  /*
    Supabase unreachable (owner, 2026-11-02: the project was paused, and a signed-in member's "/" → /downloads → a /login
    that couldn't load either) is not a sign-out: the member gets the landing — the same paste box, no database needed —
    and `?guest=1` keeps the middleware and the landing's own script from sending them straight back here. Only the auth
    server's own "no" goes to /login (getUserBounded tells the two apart).
  */
  // 2.5 s: a healthy getUser is well under 0.5 s, and a paused project's address hangs at DNS for ~8 s
  const auth = await getUserBounded(supabase, 2500);
  if (auth.kind === "timeout") redirect("/?guest=1");
  if (auth.kind === "signed-out") redirect("/login?next=/downloads");
  const { user } = auth;

  /*
    Three cached reads, nothing else (owner, 2026-11-01: "the plan is to reduce the landing and Download weight"). The
    wallpaper library (streamed since 2026-10-09 for the Wallpapers card's rotating photos) and the Frenz AI promotion
    are gone with what they fed: the Wallpapers card is static and Frenz AI is a plain glass row.
  */
  const [profile, platformStatus, multiLink, landing, studio] = await Promise.all([
    getHomeProfile(user.id),
    // the supported-platforms strip lives inside a client component, so its status arrives as a prop from here
    getPlatformStatus(),
    // the batch downloader's admin visibility switch
    getMultiLinkSettings(),
    // the service-status warning switch (cached)
    getLandingSettings(),
    // "More from Frenz Studio" links (cached; empty ⇒ no button)
    getStudioLinks(),
  ]);
  if (!profile?.handle) redirect("/welcome");

  return (
    /*
      No `rightRail`. The panels used to be passed here and were `hidden xl:flex`,
      so below 1280px — every phone, most tablets — Storage, Quick Actions,
      Categories and Learn did not render at all. They now live INSIDE
      DownloadsPage, in a grid that stacks on small screens and becomes a sticky
      sidebar at `xl`, which is one tree rather than two behind media queries.
    */
    /* `AppContent` is on the synchronous shell above, so it flushes with the
       skeleton rather than waiting for this data. */
    <DownloadsPage
      notice={landing.serviceNoticeEnabled ? <ServiceNotice /> : null}
      studio={<StudioMore links={visibleStudioLinks(studio)} />}
      platformStatus={platformStatus}
      multiLink={publicMultiLinkConfig(multiLink)}
    />
  );
}
