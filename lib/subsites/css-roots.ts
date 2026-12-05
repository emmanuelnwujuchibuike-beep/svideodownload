/**
 * The files the subdomain pages render (ad., ai., wallpapers.frenzsave.com). scripts/critical-css.mjs compiles their CSS
 * at the start of every build into lib/perf/critical/subsites.ts — the ONLY stylesheet those pages carry, inlined in
 * their HTML (lib/subsites/document.ts). Static imports are followed from here, so a component a page uses is covered.
 */
export const SUBSITE_CSS_ROOTS = ["app/ads-site", "app/ai-site", "app/wallpapers-site", "app/social-site", "app/exclusive-site"] as const;
