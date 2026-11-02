import { DownloadsSkeleton } from "@/features/downloads/downloads-skeleton";
import { CriticalStyles } from "@/features/perf/critical-styles";
import { CRITICAL_CSS as DOWNLOADS_CSS } from "@/lib/perf/critical/downloads";

/**
 * 🔴 /downloads gets a SHAPED skeleton, not the shared 2px stripe (owner,
 * 2026-08-10: "avoid too much white screen, especially when a user is landing on
 * the download page").
 *
 * The shared `PageLoader` is right for an in-app navigation — the previous page
 * is still painted underneath, so a progress stripe is all that is needed. On a
 * COLD entry there is nothing underneath: the visitor gets a white document with
 * a hairline on it until `auth.getUser()` and three DB reads finish.
 *
 * This route WAS the worst place for that: `force-dynamic` behind a sign-in
 * redirect, so every cold entry paid the full origin round trip. Since
 * 2026-11-02 it is static and CDN-served like the landing (see page.tsx), so a
 * cold entry gets the real page; the skeleton still covers a client navigation
 * whose RSC payload is in flight.
 *
 * `loading.tsx` is Next's Suspense fallback and is completely isolated from
 * prefetch, `<Link>` and the page-transition system, so changing what it renders
 * cannot affect instant navigation — the same reasoning already recorded on
 * PageLoader, and the reason this is safe to make richer.
 */
export default function Loading() {
  // the skeleton paints before the page streams in — from the same CSS (same href, written once; lib/perf/critical-css.ts)
  return (
    <>
      <CriticalStyles name="downloads" css={DOWNLOADS_CSS} />
      <DownloadsSkeleton />
    </>
  );
}
