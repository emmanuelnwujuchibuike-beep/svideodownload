import { subsiteNotFound, subsiteResponse } from "@/lib/subsites/document";
import { SOCIAL_DOC } from "@/features/social-site/document";
import { getCreatorPage } from "@/lib/social-site/data";
import { creatorPath, handleFromSegment } from "@/lib/social-site/site";

import CreatorView, { creatorMetadata } from "./view";

/**
 * me.frenzsave.com/@handle as plain HTML (lib/subsites/document.ts). Built on its first visit, rebuilt hourly — so a
 * member who turns "Search engine indexing" off leaves this site within the hour. Nothing is built at deploy time.
 */
export const revalidate = 3600;
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

export async function GET(_request: Request, ctx: { params: Promise<{ handle: string }> }) {
  const handle = handleFromSegment((await ctx.params).handle);
  const creator = handle ? await getCreatorPage(handle) : null;
  if (!creator) return subsiteNotFound(SOCIAL_DOC);
  return subsiteResponse(SOCIAL_DOC, { meta: creatorMetadata(creator), body: CreatorView({ creator }), path: creatorPath(creator.handle) });
}
