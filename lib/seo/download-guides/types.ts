import type { PlatformId } from "@/types";

/**
 * The SEO download guides (owner's SEO brief, 2026-11-28): one reusable template (features/seo/download-guide-page.tsx)
 * filled by one record per page. Every page answers a real search ("save snapchat stories without screen recording")
 * with the real tool embedded in its hero, and its own copy — no two pages share sentences
 * (download-guides.test.ts measures it).
 *
 * 🔴 TRUTH RULE: a page may only claim what Frenzsave actually does. download-guides.test.ts checks the claims against
 * the platform's real capabilities (lib/platforms.ts `watermarkFree`, the extractors in server/extractors/). A page
 * whose subject Frenzsave cannot do (`kind: "howto"` — GTA clipping, screen recording, YouTube) never says it can: it is
 * an honest how-to that names the right tool for the job and where Frenzsave fits.
 */
export type GuideFeatureId = "hd" | "no-watermark" | "bulk" | "free" | "devices" | "photos" | "stories";

export interface GuideFeature {
  id: GuideFeatureId;
  /** the feature's heading on this page */
  title: string;
  /** one or two sentences specific to this page */
  body: string;
}

export interface GuideStep {
  title: string;
  body: string;
  /** the step image's alt text — describes what the picture shows */
  imageAlt: string;
}

export interface DownloadGuide {
  /** the URL slug at the site root, also the canonical */
  slug: string;
  /** "tool": Frenzsave does this directly. "howto": an honest guide to a job Frenzsave does not do itself. */
  kind: "tool" | "howto";
  /** the platform the tool saves from (tool pages) */
  platform?: PlatformId;
  /** a short name for breadcrumbs, link lists and the footer */
  name: string;
  /** < 60 characters (title tag) */
  title: string;
  /** < 155 characters (meta description) */
  description: string;
  h1: string;
  /** the one-line subheading under the H1 */
  sub: string;
  /** the opening paragraphs, under the tool */
  intro: string[];
  /** "Why not just screen record or screenshot?" — a lead and the problems, in this platform's terms */
  whyNot: { lead: string; points: { title: string; body: string }[] };
  /** exactly three steps */
  steps: [GuideStep, GuideStep, GuideStep];
  /** extra sections of genuinely useful copy */
  sections: { h2: string; paragraphs: string[] }[];
  features: GuideFeature[];
  faqs: { q: string; a: string }[];
  /** 3–5 related guide slugs, each linked with its own descriptive anchor */
  related: string[];
  /** the last meaningful content change (sitemap lastModified) */
  updated: string;
}
