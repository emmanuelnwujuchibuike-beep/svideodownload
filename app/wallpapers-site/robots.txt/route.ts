import { WALLPAPERS_SITE_URL } from "@/lib/wallpapers-site/site";

/** wallpapers.frenzsave.com/robots.txt — the whole showcase is public; its own image sitemap. */
export const dynamic = "force-static";

export function GET() {
  const body = ["User-agent: *", "Allow: /", "", `Sitemap: ${WALLPAPERS_SITE_URL}/sitemap.xml`, ""].join("\n");
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
