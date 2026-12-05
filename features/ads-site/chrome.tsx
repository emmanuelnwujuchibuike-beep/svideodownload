import { BUTTON_PRIMARY, BUTTON_SECONDARY, JsonLd, makeSiteChrome, Section } from "@/features/subsite/chrome";
import { ADS_SITE_PAGES, SELF_SERVE } from "@/lib/ads-site/site";

/* ad.frenzsave.com's chrome: the shared subdomain design (features/subsite/chrome.tsx) with the ad site's words. */

export { BUTTON_PRIMARY, BUTTON_SECONDARY, JsonLd, Section };

const pages = ADS_SITE_PAGES.map((p) => ({ href: p.path, label: p.label }));

const chrome = makeSiteChrome({
  brand: { lead: "Frenzsave", accent: "Ads" },
  menu: pages.filter((p) => p.href !== "/" && p.href !== "/apply"),
  pages,
  primary: { href: "/apply", label: "Start advertising" },
  footer: {
    blurb:
      "The advertising platform of Frenzsave — the video saver, creator studio and social app. Self-serve campaigns from a few dollars, and managed campaigns for brands and agencies.",
    pagesTitle: "Advertising",
    linksTitle: "Advertisers",
    links: [
      { href: SELF_SERVE.create, label: "Create a campaign" },
      { href: SELF_SERVE.campaigns, label: "My campaigns" },
    ],
    note: "All prices in US dollars.",
  },
  closing: {
    title: "Put your brand in front of Frenzsave",
    primary: { href: "/apply", label: "Start advertising" },
    secondary: { href: "/pricing", label: "See pricing" },
  },
});

export const AdsHeader = chrome.Header;
export const AdsFooter = chrome.Footer;
export const Breadcrumbs = chrome.Breadcrumbs;
export const PageIntro = chrome.PageIntro;
export const ClosingCta = chrome.ClosingCta;
