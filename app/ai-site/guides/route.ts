import { subsiteResponse } from "@/lib/subsites/document";
import { AI_DOC } from "@/features/ai-site/document";
import { AiKeywordHub, aiHubMetadata } from "@/features/ai-site/keywords";

/** ai.frenzsave.com/guides — every keyword page (lib/ai-site/keywords.ts), by group. */
export const dynamic = "force-static";

export async function GET() {
  return subsiteResponse(AI_DOC, { meta: aiHubMetadata, body: AiKeywordHub(), path: "/guides" });
}
