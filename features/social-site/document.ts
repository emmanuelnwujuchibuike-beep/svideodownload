import type { SubsiteDocument } from "@/lib/subsites/document";

import { SocialFooter, SocialHeader } from "./chrome";
import { PLAYER_SCRIPT } from "./player-script";

/**
 * me.frenzsave.com's page frame (lib/subsites/document.ts). Post covers and avatars come from Supabase storage: the
 * connection opens while the HTML still arrives (slow 4G budget, 2 s).
 */
/** Most post covers and every post video are on media.frenzsave.com: its connection is open before the first tap. */
const MEDIA_ORIGIN = "https://media.frenzsave.com";
const IMAGE_ORIGIN =process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : null;

export const SOCIAL_DOC: SubsiteDocument = {
  template: "%s · Frenz Social",
  Header: SocialHeader,
  Footer: SocialFooter,
  folder: "/social-site",
  preconnect: [...(IMAGE_ORIGIN ? [IMAGE_ORIGIN] : []), MEDIA_ORIGIN],
  // a post opens and plays in place, like Download History (player-script.ts)
  script: PLAYER_SCRIPT,
};
