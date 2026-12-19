import { corsPreflight } from "@/lib/api/cors";
import { noStore } from "@/lib/api/edge-cache";
import { ok } from "@/lib/api/respond";
import { getShowcaseSlides } from "@/lib/ai/showcase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflight();
}

/**
 * GET /api/v1/app/ai-showcase — the Frenz AI showcase slides the admin edits (Admin → AI → Showcase), for the app's
 * AI tool pages (owner, 2026-12-19: "design this page like the website with hero videos and image set by admin").
 * The same list the website bakes into its AI pages: enabled slides only, each with its tool, words, image and
 * optional clip. Read from the data cache (lib/ai/showcase/server.ts), so it is not a database round trip; it fails
 * open to the starter slides. Public — nothing in it is per member.
 */
export async function GET() {
  const slides = await getShowcaseSlides().catch(() => []);
  return noStore(
    ok({
      slides: slides.map((s) => ({ id: s.id, chip: s.chip, title: s.title, highlight: s.highlight, description: s.description, target: s.target, image: s.image ? { sm: s.image.sm, lg: s.image.lg, width: s.image.width, height: s.image.height } : null, video: s.video ? { url: s.video.url } : null, alt: s.alt })),
    }),
  );
}
