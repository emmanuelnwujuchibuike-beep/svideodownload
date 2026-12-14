import { BUTTON_PRIMARY, BUTTON_SECONDARY, JsonLd, makeSiteChrome, Section } from "@/features/subsite/chrome";
import { adsHeroScene } from "@/lib/ads-site/hero-art";
import { ADS_SITE_PAGES, SELF_SERVE } from "@/lib/ads-site/site";
import type { TopicGroup } from "@/lib/ads-site/topics";
import type { HeroArt } from "@/features/subsite/hero";
import type { ComponentProps } from "react";

import { ADS_HERO_IMAGES } from "./hero-images";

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

/** The picture of a page (lib/ads-site/hero-art.ts): its own scene, else the home scene, else none. */
export function adsHeroArt(page: string, group?: TopicGroup): { art: HeroArt | null; scene: string } {
  const scene = adsHeroScene(page, group) ?? "home";
  const art = ADS_HERO_IMAGES[scene] ?? ADS_HERO_IMAGES.home ?? null;
  return { art, scene: ADS_HERO_IMAGES[scene] ? scene : "home" };
}

/** A page's opening over its Blender room (owner, 2026-12-12): `page` is its path, `group` a keyword page's topic group. */
export function PageIntro({ page, group, ...rest }: Omit<ComponentProps<typeof chrome.PageIntro>, "art" | "scene"> & { page: string; group?: TopicGroup }) {
  const { art, scene } = adsHeroArt(page, group);
  return <chrome.PageIntro {...rest} art={art} scene={scene} />;
}
export const ClosingCta = chrome.ClosingCta;
