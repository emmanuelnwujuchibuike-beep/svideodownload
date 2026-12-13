import type { Metadata } from "next";
import type { ReactNode } from "react";

import { DOWNLOAD_SITE_URL } from "@/lib/download-site/site";
import { STUDIO_CSS } from "@/features/download-site/studio-css";
import { MAIN_LINK_WARM_SCRIPT } from "@/lib/subsites/scripts";

/*
  download.frenzsave.com (lib/download-site/site.ts). Every page's relative canonical and share URL resolves against THIS
  host, not frenzsave.com: one address per page, the one Google should index. The share picture is the shared card on
  frenzsave.com (an image path here would be sent to the main site by the router).

  No stylesheet import: the downloader pages paint from CSS in their own HTML (lib/perf/critical-css.ts), and /guides
  brings its own (guides/layout.tsx).
*/
export const metadata: Metadata = {
  metadataBase: new URL(DOWNLOAD_SITE_URL),
  openGraph: { siteName: "Frenzsave Download", images: [{ url: "https://www.frenzsave.com/opengraph-image", width: 1200, height: 630, alt: "Frenzsave" }] },
  twitter: { card: "summary_large_image", images: ["https://www.frenzsave.com/opengraph-image"] },
};

export default function DownloadSiteLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* emmanuelstudio's look and on-scroll motion for this site, in the HTML (hoisted to <head>, sent once) */}
      <style href="dls-studio" precedence="high">
        {STUDIO_CSS}
      </style>
      {children}
      {/* the frenzsave.com links (Sign in, Plans, Help …): warm after load, spinner on tap (lib/subsites/scripts.ts) */}
      <script dangerouslySetInnerHTML={{ __html: MAIN_LINK_WARM_SCRIPT }} />
    </>
  );
}
