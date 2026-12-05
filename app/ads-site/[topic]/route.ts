import { subsiteNotFound, subsiteResponse } from "@/lib/subsites/document";
import { ADS_DOC } from "@/features/ads-site/document";
import { AD_TOPIC_SLUGS } from "@/lib/ads-site/topic-slugs";
import { getAdTopic } from "@/lib/ads-site/topics";

import TopicView, { topicMetadata } from "./view";

/** ad.frenzsave.com/<topic> — one keyword page (lib/ads-site/topics.ts), built at deploy and refreshed hourly for its prices. */
export const revalidate = 3600;
export const dynamicParams = false;

export function generateStaticParams() {
  return AD_TOPIC_SLUGS.map((topic) => ({ topic }));
}

export async function GET(_request: Request, ctx: { params: Promise<{ topic: string }> }) {
  const { topic } = await ctx.params;
  const t = getAdTopic(topic);
  if (!t) return subsiteNotFound(ADS_DOC);
  return subsiteResponse(ADS_DOC, { meta: topicMetadata(t), body: await TopicView({ topic: t }), path: `/${t.slug}` });
}
