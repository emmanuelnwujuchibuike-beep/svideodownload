import { PageRefresh } from "@/features/app-shell/page-refresh";
import { DeferredAdFurniture } from "@/features/monetization/deferred-ad-furniture";

/**
 * download.frenzsave.com's shell (owner, 2026-12-05) — its own route group, not (marketing).
 *
 * The marketing shell also mounts the app's floating bottom nav (Home, Feed, History, Chats), the reel warm-up and the
 * Frenz AI job alert: all of them belong to frenzsave.com's app, and on this site every one of those tabs would leave
 * for another domain. The downloader site keeps only what its pages use — the site-wide ad furniture, with the same
 * room reserved for the top and bottom ad bars — and its own header and footer (features/download-site/chrome.tsx).
 */
export default function DownloadSiteGroupLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div style={{ paddingTop: "calc(var(--frenz-announce-h, 0px) + var(--frenz-topbanner-h, 0px))" }}>
        <PageRefresh>{children}</PageRefresh>
      </div>
      <div aria-hidden style={{ height: "var(--frenz-bottomad-h, 0px)" }} />
      <DeferredAdFurniture />
    </>
  );
}
