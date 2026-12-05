import type { Metadata } from "next";
import type { ReactNode } from "react";

// The marketing tree's light stylesheet — lib/perf/css-entry.ts lists this folder among its roots, so its classes are in it.
import "../entry.css";

import { WallpapersFooter, WallpapersHeader } from "@/features/wallpapers-site/chrome";
import { WALLPAPERS_SITE_URL } from "@/lib/wallpapers-site/site";

/**
 * wallpapers.frenzsave.com — a search showcase for the wallpaper library (owner, 2026-12-05: "only for strong google
 * seo"). middleware.ts serves the `wallpapers.` host from this folder; pages regenerate hourly from the live library.
 * The gallery itself stays at frenzsave.com/wallpapers for everyone and is never redirected. No ads, no service worker,
 * no session here (lib/monetization/ad-free-routes.ts, features/app-shell/deferred-shell.tsx).
 */
export const metadata: Metadata = {
  metadataBase: new URL(WALLPAPERS_SITE_URL),
  title: { default: "Free HD wallpapers for phone and desktop", template: "%s · Frenz Wallpapers" },
  applicationName: "Frenz Wallpapers",
  manifest: null,
};

export default function WallpapersSiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-foreground focus:px-4 focus:py-2 focus:text-background">
        Skip to content
      </a>
      <WallpapersHeader />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6">
        {children}
      </main>
      <WallpapersFooter />
    </div>
  );
}
