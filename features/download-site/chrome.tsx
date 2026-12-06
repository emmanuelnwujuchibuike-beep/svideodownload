import NextLink from "next/link";

import { BUTTON_PRIMARY, BUTTON_SECONDARY, JsonLd, makeSiteChrome, Section, type SiteLink } from "@/features/subsite/chrome";
import { MAIN_SITE_URL, continueOnMainHref } from "@/lib/download-site/site";
import { DOWNLOAD_GUIDES } from "@/lib/seo/download-guides";
import { getPrimaryPages } from "@/lib/seo/seo-pages";

/*
  download.frenzsave.com's chrome: the shared subdomain design (features/subsite/chrome.tsx) with the downloader's words.
  Server-rendered with no client JavaScript (the phone menu is a <details>). The footer lists EVERY downloader page and
  guide, so each one is one click from any page (owner, 2026-12-05: "well indexed download pages at the footer"), plus
  the other Frenzsave sites and the legal pages (shared footer).
*/

export { BUTTON_PRIMARY, BUTTON_SECONDARY, JsonLd, Section };

/** The platform pages, as footer and grid links: "TikTok downloader" → /tiktok-video-downloader. */
export const PLATFORM_LINKS: readonly SiteLink[] = getPrimaryPages().map((p) => ({ href: `/${p.slug}`, label: `${p.brand} downloader` }));
const platformSlugs = new Set(getPrimaryPages().map((p) => p.slug));
/** The guides that are not a platform page's own URL. */
export const GUIDE_LINKS: readonly SiteLink[] = DOWNLOAD_GUIDES.filter((g) => !platformSlugs.has(g.slug)).map((g) => ({ href: `/${g.slug}`, label: g.name }));

/** Signing in happens on frenzsave.com, where the account lives (owner chose "Continue on frenzsave.com"). */
export const SIGN_IN = { href: continueOnMainHref(), label: "Sign in" } as const;

const chrome = makeSiteChrome({
  // an app page: its own pages open through the app router, prefetched — instant, no full reload (owner 2026-12-05)
  link: NextLink,
  brand: { lead: "Frenzsave", accent: "Download" },
  menu: [
    { href: "/#platforms", label: "Platforms" },
    { href: "/#how", label: "How it works" },
    { href: "/guides", label: "Guides" },
    { href: "/#faq", label: "FAQ" },
  ],
  pages: [
    { href: "/", label: "Video downloader" },
    { href: "/#platforms", label: "Supported platforms" },
    { href: "/#how", label: "How it works" },
    { href: "/guides", label: "All download guides" },
    { href: "/#faq", label: "Questions" },
  ],
  primary: SIGN_IN,
  footer: {
    blurb:
      "Frenzsave Download saves videos, photos and audio from TikTok, Instagram, Snapchat, Facebook, X, Pinterest, Telegram, Reddit, Vimeo, LinkedIn and Threads to your phone or computer. Free, in your browser. Only save content you own or have permission to keep.",
    columns: [
      { title: "Downloaders", links: PLATFORM_LINKS },
      { title: "Guides", links: GUIDE_LINKS },
    ],
    pagesTitle: "This site",
    linksTitle: "Your account",
    links: [
      { href: SIGN_IN.href, label: "Sign in" },
      // one page signs in and creates accounts (no /signup — it was a 404, owner 2026-12-05)
      { href: `${MAIN_SITE_URL}/login?signup=1`, label: "Create a free account" },
      { href: `${MAIN_SITE_URL}/help`, label: "Help Center" },
      { href: `${MAIN_SITE_URL}/pricing`, label: "Plans" },
    ],
    note: "Frenzsave is not affiliated with TikTok, Instagram, Snapchat or any other platform named on this site.",
  },
  closing: {
    title: "Save your next video",
    primary: { href: "/#download", label: "Paste a link" },
    secondary: { href: "/guides", label: "Read the guides" },
  },
});

export const DownloadSiteHeader = chrome.Header;
export const DownloadSiteFooter = chrome.Footer;
export const PageIntro = chrome.PageIntro;
export const ClosingCta = chrome.ClosingCta;
