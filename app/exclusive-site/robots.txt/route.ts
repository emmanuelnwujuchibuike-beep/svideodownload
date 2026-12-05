import { EXCLUSIVE_SITE_URL } from "@/lib/exclusive-site/site";

/** exclusive.frenzsave.com/robots.txt — the whole site is public; its own sitemap. (The main site's robots is app/robots.ts.) */
export const dynamic = "force-static";

export function GET() {
  const body = ["User-agent: *", "Allow: /", "", `Sitemap: ${EXCLUSIVE_SITE_URL}/sitemap.xml`, ""].join("\n");
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
