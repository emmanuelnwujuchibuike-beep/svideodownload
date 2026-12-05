import { subsiteResponse } from "@/lib/subsites/document";
import { WALLPAPERS_DOC } from "@/features/wallpapers-site/document";
import { WallpapersKeywordHub, wallpapersHubMetadata } from "@/features/wallpapers-site/keywords";

/** wallpapers.frenzsave.com/guides — every keyword page (lib/wallpapers-site/keywords.ts), by group. */
export const dynamic = "force-static";

export async function GET() {
  return subsiteResponse(WALLPAPERS_DOC, { meta: wallpapersHubMetadata, body: WallpapersKeywordHub(), path: "/guides" });
}
