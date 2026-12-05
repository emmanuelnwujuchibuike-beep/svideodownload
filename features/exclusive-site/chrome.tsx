import { BUTTON_PRIMARY, BUTTON_SECONDARY, JsonLd, makeSiteChrome, Section } from "@/features/subsite/chrome";
import { EARN_START, EXCLUSIVE_FEED, MAIN_SITE_URL } from "@/lib/exclusive-site/site";

/* exclusive.frenzsave.com's chrome: the shared subdomain design (features/subsite/chrome.tsx) with Frenz Exclusive's words. */

export { BUTTON_PRIMARY, BUTTON_SECONDARY, JsonLd, Section };

/** /earn/start on frenzsave.com: sign in, then straight onto the creator's own Exclusive setup. */
export const START = { href: EARN_START, label: "Start earning" } as const;
export const OPEN_FEED = { href: EXCLUSIVE_FEED, label: "See the exclusive feed" } as const;

const chrome = makeSiteChrome({
  brand: { lead: "Frenz", accent: "Exclusive" },
  menu: [
    { href: "/#what", label: "What it is" },
    { href: "/#feed", label: "The feed" },
    { href: "/#blur", label: "The blur" },
    { href: "/#fees", label: "Fees" },
    { href: "/#guides", label: "Guides" },
  ],
  pages: [
    { href: "/", label: "Overview" },
    { href: "/#feed", label: "How the feed looks" },
    { href: "/#blur", label: "How the blur works" },
    { href: "/#fees", label: "Fees" },
    { href: "/#guides", label: "Guides" },
  ],
  primary: { ...START, short: "Start" },
  footer: {
    blurb: "Frenz Exclusive: creator subscriptions on Frenzsave. Set a monthly price, post photos and videos only subscribers can open, and withdraw to your bank.",
    pagesTitle: "Frenz Exclusive",
    linksTitle: "In the app",
    links: [
      { href: EXCLUSIVE_FEED, label: "Exclusive feed" },
      { href: `${MAIN_SITE_URL}/help`, label: "Help Center" },
      { href: `${MAIN_SITE_URL}/terms`, label: "Terms" },
    ],
    note: "No member's post appears on this site. The pictures here are illustrations.",
  },
  closing: {
    title: "Ready to monetise your content?",
    primary: START,
    secondary: OPEN_FEED,
  },
});

export const ExclusiveHeader = chrome.Header;
export const ExclusiveFooter = chrome.Footer;
export const PageIntro = chrome.PageIntro;
export const ClosingCta = chrome.ClosingCta;
