import type { Metadata } from "next";
import type { ReactNode } from "react";

import { AppOverlays } from "@/features/app-shell/app-overlays";
import { AppSidebar } from "@/features/app-shell/app-sidebar";
import { AppTopbar } from "@/features/app-shell/app-topbar";
import { MobileNav } from "@/features/app-shell/mobile-nav";
import { CriticalStyles } from "@/features/perf/critical-styles";
import { LateStylesheet } from "@/features/perf/late-stylesheet";
import { CRITICAL_CSS as PROFILE_CSS } from "@/lib/perf/critical/profile";

// No stylesheet import (2026-11-01): profile pages paint from CSS in their own HTML and load app/app.css after
// hydration — lib/perf/critical-css.ts.

/** App-only (lib/auth/app-only-paths.ts): never indexed. Pages without their own `robots` inherit this. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * Profile pages get the same shell as the rest of the app on desktop — the
 * home-style left sidebar + top bar — so navigation is identical everywhere.
 * On mobile the page's own top bar + the bottom MobileNav own navigation (the
 * desktop sidebar/topbar are hidden on small screens), so nothing is duplicated.
 *
 * Deliberately synchronous — no auth/profile fetch. `handle` only exists for
 * `AppSidebar`'s prop signature (its nav build ignores it); the shell must
 * paint instantly regardless of auth state, never block on a round-trip.
 * Each child page keeps its own guard.
 */
export default function ProfileSectionLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen">
      {/* first paint from CSS in this HTML; the full sheet after hydration (lib/perf/critical-css.ts) */}
      <CriticalStyles name="profile" css={PROFILE_CSS} />
      <LateStylesheet sheet="app" />
      <AppSidebar handle={null} />
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Desktop top bar — mobile uses the page's own SiteHeader instead */}
        <div className="hidden lg:block">
          <AppTopbar />
        </div>
        {children}
      </div>
      <MobileNav />
      <AppOverlays />
    </div>
  );
}
