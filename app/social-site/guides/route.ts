import { subsiteResponse } from "@/lib/subsites/document";
import { SOCIAL_DOC } from "@/features/social-site/document";
import { SocialKeywordHub, socialHubMetadata } from "@/features/social-site/keywords";

/** me.frenzsave.com/guides — every keyword page (lib/social-site/keywords.ts), by group. */
export const dynamic = "force-static";

export async function GET() {
  return subsiteResponse(SOCIAL_DOC, { meta: socialHubMetadata, body: SocialKeywordHub(), path: "/guides" });
}
