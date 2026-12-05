import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { categoryHubMetadata, CategoryHubView } from "@/features/social/category-hub-view";
import { CriticalStyles } from "@/features/perf/critical-styles";
import { LateStylesheet } from "@/features/perf/late-stylesheet";
import { CRITICAL_CSS as DOWNLOADER_CSS } from "@/lib/perf/critical/downloader";
import { CATEGORIES, isCategory } from "@/lib/social/categories";

/*
 * Static by contract, not by inference. Vercel was building `/` as DYNAMIC while
 * this repo built it static, which silently made it uncacheable at the edge and
 * cost ~800-4700ms of TTFB before anyone noticed. This page reads no cookies, no
 * headers and no searchParams, so it declares that rather than hoping the builder
 * infers it. ISR still applies via `revalidate` in app/layout.tsx.
 */
export const dynamic = "force-static";

/*
  The category hubs (`/sports`, `/news`, …) — this slot's only pages on frenzsave.com since 2026-12-05.

  The platform downloader pages (`/tiktok-video-downloader` …) and the download guides that shared this slot MOVED to
  download.frenzsave.com (owner chose "Move them"): app/(download)/download-site/[downloader]/page.tsx renders them, and
  the middleware sends every old address there with a 308 (lib/download-site/site.ts LEGACY_DOWNLOAD_REDIRECTS).
  frenzsave.com's own home and paste box never moved.
*/
export function generateStaticParams() {
  return CATEGORIES.map((downloader) => ({ downloader }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ downloader: string }> }): Promise<Metadata> {
  const { downloader } = await params;
  return isCategory(downloader) ? categoryHubMetadata(downloader) : {};
}

export default async function CategoryHubPage({ params }: { params: Promise<{ downloader: string }> }) {
  const { downloader } = await params;
  if (!isCategory(downloader)) notFound();
  return (
    <>
      {/* first paint from CSS in this HTML; the full sheet after hydration (lib/perf/critical-css.ts) */}
      <CriticalStyles name="downloader" css={DOWNLOADER_CSS} />
      <LateStylesheet sheet="entry" />
      <SiteHeader />
      <CategoryHubView category={downloader} />
      <SiteFooter />
    </>
  );
}
