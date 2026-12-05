import { EXTRA_SECTIONS } from "./extra-sections";
import { HOWTO_GUIDES } from "./howto";
import { PLATFORM_GUIDES } from "./platforms";
import { SNAPCHAT_GUIDES } from "./snapchat";
import { TIKTOK_GUIDES } from "./tiktok";
import type { DownloadGuide } from "./types";

export type { DownloadGuide, GuideFeature, GuideFeatureId, GuideStep } from "./types";

/**
 * Every SEO download guide, in the order the Guides hub, the footer's "Downloaders" column and the sitemap list them
 * (owner's SEO brief, 2026-11-28). One record per page; the template is features/seo/download-guide-page.tsx and the
 * route is app/(download)/download-site/[downloader]/page.tsx (download.frenzsave.com since 2026-12-05).
 */
export const DOWNLOAD_GUIDES: readonly DownloadGuide[] = [...SNAPCHAT_GUIDES, ...TIKTOK_GUIDES, ...PLATFORM_GUIDES, ...HOWTO_GUIDES].map((g) => ({
  ...g,
  sections: [...g.sections, ...(EXTRA_SECTIONS[g.slug] ?? [])],
}));

export const DOWNLOAD_GUIDE_SLUGS: readonly string[] = DOWNLOAD_GUIDES.map((g) => g.slug);

/** The four the homepage links to (SEO brief §6: the most important guides). */
export const HOMEPAGE_GUIDE_SLUGS = ["save-snapchat-stories", "tiktok-downloader-no-watermark", "download-multiple-tiktok-videos", "clip-gta-5-gameplay"] as const;

export function getDownloadGuide(slug: string): DownloadGuide | undefined {
  return DOWNLOAD_GUIDES.find((g) => g.slug === slug);
}
