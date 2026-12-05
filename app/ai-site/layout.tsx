import type { Metadata } from "next";
import type { ReactNode } from "react";

// The marketing tree's light stylesheet — lib/perf/css-entry.ts lists this folder among its roots, so its classes are in it.
import "../entry.css";

import { AiFooter, AiHeader } from "@/features/ai-site/chrome";
import { AI_SITE_URL } from "@/lib/ai-site/site";

/**
 * ai.frenzsave.com — the public Frenz AI site (owner, 2026-12-05). middleware.ts serves the `ai.` host from this
 * folder; its pages are static (the explainers) or regenerated hourly from the live AI plans (pricing, the overview).
 * No ads, no service worker, no session: lib/monetization/ad-free-routes.ts and features/app-shell/deferred-shell.tsx
 * leave them out here. The tools stay on frenzsave.com/ai.
 */
export const metadata: Metadata = {
  metadataBase: new URL(AI_SITE_URL),
  title: { default: "Frenz AI — AI video, lip sync and voice tools", template: "%s · Frenz AI" },
  applicationName: "Frenz AI",
  manifest: null,
};

export default function AiSiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-foreground focus:px-4 focus:py-2 focus:text-background">
        Skip to content
      </a>
      <AiHeader />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6">
        {children}
      </main>
      <AiFooter />
    </div>
  );
}
