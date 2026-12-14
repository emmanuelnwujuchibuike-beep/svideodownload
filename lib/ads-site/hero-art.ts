import type { TopicGroup } from "./topics";

/**
 * ad.frenzsave.com's hero pictures (owner, 2026-12-12: the emmanuelstudio page-hero style, rendered in Blender, each
 * matching what its page is for; ad. after download.). The same plaster wall and oak shelf as download.frenzsave.com,
 * with the ad site's own objects. Every page maps to ONE scene: each main page its own, the keyword pages by their topic
 * group. The ad site has no dark theme, so there is one (day) render per scene.
 *
 * Rendered by scripts/art/ad-heroes.py, encoded by scripts/art/ad-heroes-encode.mjs into features/ads-site/heroes/,
 * which also writes the static imports (features/ads-site/hero-images.ts). Pure data — lib/ads-site/hero-art.test.ts
 * holds every page to a scene that has its files.
 */

export const ADS_HERO_SCENES = [
  "home",
  "pricing",
  "placements",
  "offers",
  "solutions",
  "guide",
  "apply",
  "contact",
  "location",
  "format",
  "goal",
  "interest",
] as const;

export type AdsHeroScene = (typeof ADS_HERO_SCENES)[number];

/** What each scene shows (for the docs and the test's messages). */
export const ADS_HERO_SUBJECT: Readonly<Record<AdsHeroScene, string>> = {
  home: "a megaphone, a phone showing an ad and a plant on an oak shelf",
  pricing: "a price tag with a dollar sign on a peg, a stack of coins and a receipt roll",
  placements: "framed screens on the wall in the shapes of the formats: a banner, a tall phone ad, a square",
  offers: "gift boxes tied with brass, a percent tag hanging above them",
  solutions: "wooden building blocks, some in Frenz colours, stacked into a little tower",
  guide: "an open book on a walnut rest and a brass compass beside it",
  apply: "a clipboard with a form leaning on the wall, a pen and a mug",
  contact: "a walnut letter rack with envelopes on the wall, a phone on the shelf below",
  location: "a desk globe and a map pin",
  format: "a film reel, photo prints and a phone playing a video ad",
  goal: "a target on the wall with a dart in it, bar blocks rising on the shelf",
  interest: "headphones on a peg, a camera, books and a plant",
};

const BY_PATH: Readonly<Record<string, AdsHeroScene>> = {
  "/": "home",
  "/pricing": "pricing",
  "/ad-placements": "placements",
  "/offers": "offers",
  "/solutions": "solutions",
  "/advertising-guide": "guide",
  "/apply": "apply",
  "/contact": "contact",
};

const BY_GROUP: Readonly<Record<TopicGroup, AdsHeroScene>> = {
  location: "location",
  format: "format",
  goal: "goal",
  interest: "interest",
};

/** The scene of a page: a main page by its path, a keyword page by its topic group; null when neither is known. */
export function adsHeroScene(path: string, group?: TopicGroup): AdsHeroScene | null {
  if (group) return BY_GROUP[group] ?? null;
  return BY_PATH[path] ?? null;
}
