import { subsiteResponse } from "@/lib/subsites/document";
import { EXCLUSIVE_DOC } from "@/features/exclusive-site/document";
import { ExclusiveKeywordHub, exclusiveHubMetadata } from "@/features/exclusive-site/keywords";

/** exclusive.frenzsave.com/guides — every keyword page (lib/exclusive-site/keywords.ts), by group. */
export const dynamic = "force-static";

export async function GET() {
  return subsiteResponse(EXCLUSIVE_DOC, { meta: exclusiveHubMetadata, body: ExclusiveKeywordHub(), path: "/guides" });
}
