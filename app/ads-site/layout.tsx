import type { Metadata } from "next";
import type { ReactNode } from "react";

// The marketing tree's light stylesheet — lib/perf/css-entry.ts lists this folder among its roots, so its classes are in it.
import "../entry.css";

import { AdsFooter, AdsHeader } from "@/features/ads-site/chrome";
import { RefCarry } from "@/features/ads-site/ref-carry";
import { ADS_SITE_URL } from "@/lib/ads-site/site";

/**
 * ad.frenzsave.com — the advertising site (owner, 2026-12-04). middleware.ts serves the `ad.` host from this folder;
 * its pages are static and regenerated hourly from the admin's live settings. No third-party ads, no service worker,
 * no session: lib/monetization/ad-free-routes.ts and features/app-shell/deferred-shell.tsx leave them out here.
 */
export const metadata: Metadata = {
  metadataBase: new URL(ADS_SITE_URL),
  title: { default: "Frenzsave Ads — advertise to Frenzsave's audience", template: "%s · Frenzsave Ads" },
  applicationName: "Frenzsave Ads",
  // the app's install manifest belongs to frenzsave.com, not to this site
  manifest: null,
};

export default function AdsSiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-foreground focus:px-4 focus:py-2 focus:text-background">
        Skip to content
      </a>
      <AdsHeader />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6">
        {children}
      </main>
      <AdsFooter />
      {/* a creator's referral code, carried to the self-serve steps on frenzsave.com */}
      <RefCarry />
    </div>
  );
}
