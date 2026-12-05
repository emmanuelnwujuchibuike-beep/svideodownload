import { SOCIAL_SITE_URL } from "@/lib/social-site/site";

/** me.frenzsave.com/robots.txt — the whole showcase is public (it only holds what may be indexed); its own sitemap. */
export const dynamic = "force-static";

export function GET() {
  const body = ["User-agent: *", "Allow: /", "", `Sitemap: ${SOCIAL_SITE_URL}/sitemap.xml`, ""].join("\n");
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
