import { DOWNLOAD_SITE_URL } from "@/lib/download-site/site";

/**
 * download.frenzsave.com/robots.txt — every page open to every crawler, Google's included (owner, 2026-12-05: "crawler
 * … should not be limited"); only the API is left out, as on frenzsave.com. Its own sitemap.
 */
export const dynamic = "force-static";

export function GET() {
  const body = ["User-agent: *", "Allow: /", "Disallow: /api/", "", `Sitemap: ${DOWNLOAD_SITE_URL}/sitemap.xml`, ""].join("\n");
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
