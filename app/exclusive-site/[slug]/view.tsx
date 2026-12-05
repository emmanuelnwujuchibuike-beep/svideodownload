import { ExclusiveGuidePage, exclusivePathOf, exclusiveTitleOf } from "@/features/exclusive-site/guide";
import { EARN_GUIDE_SLUGS } from "@/lib/exclusive-site/site";
import { exclusivePageMetadata } from "@/lib/exclusive-site/seo";
import { liveEarnGuides } from "@/lib/seo/earn-facts";
import type { Guide } from "@/lib/seo/guides";

/** One earning guide as it is live now, and the paths of every live guide (a related link to an off one is dropped). */
export async function findGuide(slug: string): Promise<{ guide: Guide; live: string[] } | null> {
  if (!(EARN_GUIDE_SLUGS as readonly string[]).includes(slug)) return null;
  const guides = await liveEarnGuides();
  const guide = guides.find((g) => g.path === `/earn/${slug}`);
  return guide ? { guide, live: guides.map((g) => g.path) } : null;
}

export function guideMetadata(g: Guide) {
  return exclusivePageMetadata({ path: exclusivePathOf(g), title: exclusiveTitleOf(g), description: g.description, absoluteTitle: true, type: g.article ? "article" : "website", modifiedTime: g.article ? g.updated : undefined });
}

export function GuideView({ guide, live }: { guide: Guide; live: string[] }) {
  return <ExclusiveGuidePage g={guide} live={live} />;
}
