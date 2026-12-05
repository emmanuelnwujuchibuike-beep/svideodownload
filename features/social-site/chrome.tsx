import { BUTTON_PRIMARY, BUTTON_SECONDARY, JsonLd, makeSiteChrome, Section } from "@/features/subsite/chrome";
import { SOCIAL_APP } from "@/lib/social-site/site";

/* me.frenzsave.com's chrome: the shared subdomain design (features/subsite/chrome.tsx) with Frenz Social's words. */

export { BUTTON_PRIMARY, BUTTON_SECONDARY, JsonLd, Section };

/** The app on frenzsave.com — where everything on this site is watched, followed, chatted and posted (owner: it never moves). */
export const OPEN_FEED = { href: SOCIAL_APP.feed, label: "Open Frenz Social" } as const;
export const JOIN = { href: SOCIAL_APP.join, label: "Create your account" } as const;

const chrome = makeSiteChrome({
  brand: { lead: "Frenz", accent: "Social" },
  menu: [
    { href: "/#what", label: "What it is" },
    { href: "/explore", label: "Explore" },
    { href: "/#creators", label: "Creators" },
    { href: "/#faq", label: "Questions" },
  ],
  pages: [
    { href: "/", label: "Overview" },
    { href: "/explore", label: "Explore" },
  ],
  primary: { ...OPEN_FEED, short: "Open" },
  footer: {
    blurb: "Frenz Social: a feed of videos and photos, Explore, creator profiles, friends, chats and stories, inside the Frenzsave app.",
    pagesTitle: "Frenz Social",
    linksTitle: "In the app",
    links: [
      { href: SOCIAL_APP.feed, label: "Feed" },
      { href: SOCIAL_APP.friends, label: "Friends" },
      { href: SOCIAL_APP.chats, label: "Chats" },
    ],
    note: "Only public accounts that allow search engines appear on this site.",
  },
  closing: {
    title: "Join the conversation",
    primary: OPEN_FEED,
    secondary: JOIN,
  },
});

export const SocialHeader = chrome.Header;
export const SocialFooter = chrome.Footer;
export const PageIntro = chrome.PageIntro;
export const ClosingCta = chrome.ClosingCta;
