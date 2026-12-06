/**
 * ai.frenzsave.com — the public Frenz AI site (owner, 2026-12-05: "Public site only").
 *
 * The explainers that lived at frenzsave.com/frenz-ai/* move here with a permanent redirect, so their ranking follows;
 * their words stay in ONE place (lib/seo/guides.ts, held to what the product really does by its tests) and this site
 * renders them in its own design, with a pricing page from the live AI plans. The tools stay at frenzsave.com/ai,
 * where the sign-in cookie is — every "Try it" leaves for there.
 *
 * Pure and edge-safe: the middleware imports it (no guide text — the slugs only, held to the guides by a test).
 */

import { SUBSITE_ROOT_FILES, type SubsiteRouting } from "@/lib/subsites/route";

import { AI_KEYWORD_SLUGS, KEYWORD_HUB } from "./keyword-slugs";

export const AI_SITE_URL = "https://ai.frenzsave.com";

/** The internal route folder the `ai.` host is rewritten to (app/ai-site). Never a public address. */
export const AI_SITE_PREFIX = "/ai-site";

export const MAIN_SITE_URL = "https://www.frenzsave.com";

/**
 * The explainer slugs — `/frenz-ai/<slug>` in lib/seo/guides.ts, `/<slug>` here. Written out (not imported) so the
 * middleware never bundles the guide text; lib/ai-site/site.test.ts fails when the two disagree.
 */
export const AI_GUIDE_SLUGS = [
  "text-to-video",
  "image-to-video",
  "lip-sync",
  "text-to-speech",
  "voice-cloning",
  "kling-ai",
  "ai-video-prompts",
  "character-consistency",
] as const;

export interface AiSitePage {
  path: string;
  label: string;
  priority: number;
}

/** The menu: the overview, the five tools, pricing. The two tutorials and the Kling page are linked from the pages. */
export const AI_SITE_MENU: readonly AiSitePage[] = [
  { path: "/text-to-video", label: "Text to video", priority: 0.9 },
  { path: "/image-to-video", label: "Image to video", priority: 0.9 },
  { path: "/lip-sync", label: "Lip sync", priority: 0.8 },
  { path: "/text-to-speech", label: "Text to speech", priority: 0.8 },
  { path: "/voice-cloning", label: "Voice cloning", priority: 0.8 },
  { path: "/pricing", label: "Pricing", priority: 0.9 },
];

/** Every page, for the sitemap and the router. */
export const AI_SITE_PAGES: readonly AiSitePage[] = [
  { path: "/", label: "Overview", priority: 1 },
  ...AI_SITE_MENU,
  { path: "/kling-ai", label: "Kling AI", priority: 0.7 },
  { path: "/ai-video-prompts", label: "AI video prompts", priority: 0.7 },
  { path: "/character-consistency", label: "Character consistency", priority: 0.6 },
  { path: KEYWORD_HUB, label: "Guides", priority: 0.7 },
];

/** The old frenzsave.com explainers and where each one lives now. */
export const LEGACY_FRENZ_AI_REDIRECTS: Readonly<Record<string, string>> = {
  "/frenz-ai": "/",
  ...Object.fromEntries(AI_GUIDE_SLUGS.map((s) => [`/frenz-ai/${s}`, `/${s}`])),
};

export const AI_ROUTING: SubsiteRouting = {
  sub: "ai",
  folder: AI_SITE_PREFIX,
  // the menu pages and the keyword pages (lib/ai-site/keywords.ts)
  pages: [...AI_SITE_PAGES.map((p) => p.path), ...AI_KEYWORD_SLUGS.map((k) => `/${k}`)],
  files: SUBSITE_ROOT_FILES,
  legacy: LEGACY_FRENZ_AI_REDIRECTS,
};

/** The AI site's absolute URL for one of its paths. */
export const aiUrl = (path: string) => `${AI_SITE_URL}${path === "/" ? "" : path}`;

/**
 * A link written in the guides, as the AI site must print it: another explainer → its path here; a tool
 * (/ai/…, /studio/…) or any other frenzsave.com page → the absolute frenzsave.com address, where the session is.
 */
export function aiSiteHref(href: string): string {
  if (/^https?:\/\//.test(href)) return href;
  if (href === "/frenz-ai") return "/";
  if (href.startsWith("/frenz-ai/")) return href.slice("/frenz-ai".length);
  return `${MAIN_SITE_URL}${href}`;
}
