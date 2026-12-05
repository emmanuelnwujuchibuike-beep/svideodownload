import { BUTTON_PRIMARY, BUTTON_SECONDARY, JsonLd, makeSiteChrome, Section } from "@/features/subsite/chrome";
import { GALLERY_URL } from "@/lib/wallpapers-site/site";

/* wallpapers.frenzsave.com's chrome: the shared subdomain design (features/subsite/chrome.tsx) with the gallery's words. */

export { BUTTON_PRIMARY, BUTTON_SECONDARY, JsonLd, Section };

/** The gallery on frenzsave.com — where every wallpaper is downloaded, liked and saved (owner: it never moves). */
export const OPEN_GALLERY = { href: GALLERY_URL, label: "Open the gallery" } as const;

const chrome = makeSiteChrome({
  brand: { lead: "Frenz", accent: "Wallpapers" },
  menu: [{ href: "/#categories", label: "Categories" }, { href: "/#newest", label: "Newest" }, { href: "/#faq", label: "Questions" }],
  pages: [{ href: "/", label: "All categories" }],
  primary: { ...OPEN_GALLERY, short: "Gallery" },
  footer: {
    blurb: "Free full-resolution wallpapers for phone, tablet and desktop, from the Frenzsave gallery — browse by category here, download in the gallery.",
    pagesTitle: "Wallpapers",
    linksTitle: "Gallery",
    links: [OPEN_GALLERY, { href: `${GALLERY_URL}?reels=1`, label: "Browse full screen" }],
    note: "For personal use on your own devices.",
  },
  closing: {
    title: "Find your next wallpaper",
    primary: OPEN_GALLERY,
    secondary: { href: "/#categories", label: "Browse categories" },
  },
});

export const WallpapersHeader = chrome.Header;
export const WallpapersFooter = chrome.Footer;
export const PageIntro = chrome.PageIntro;
export const ClosingCta = chrome.ClosingCta;
