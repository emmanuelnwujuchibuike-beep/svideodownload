import { ADS_ROUTING } from "@/lib/ads-site/site";
import { DOWNLOAD_ROUTING } from "@/lib/download-site/site";
import { EXCLUSIVE_ROUTING } from "@/lib/exclusive-site/site";
import { AI_ROUTING } from "@/lib/ai-site/site";
import { SOCIAL_ROUTING } from "@/lib/social-site/site";
import { WALLPAPERS_ROUTING } from "@/lib/wallpapers-site/site";

import type { SubsiteRouting } from "./route";

/**
 * Every product subdomain this app serves, in the order the owner added them (2026-12-04: ad, then ai, wallpapers,
 * social, exclusive — one at a time). The middleware routes all of them through lib/subsites/route.ts.
 */
export const SUBSITES: readonly SubsiteRouting[] = [ADS_ROUTING, AI_ROUTING, WALLPAPERS_ROUTING, SOCIAL_ROUTING, EXCLUSIVE_ROUTING, DOWNLOAD_ROUTING];

/** The plain-HTML information sites (every one but the app-page sites such as download.frenzsave.com). */
export const PLAIN_SUBSITES: readonly SubsiteRouting[] = SUBSITES.filter((s) => !s.appPages);
