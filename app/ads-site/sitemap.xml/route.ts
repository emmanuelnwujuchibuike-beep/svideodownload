import { ADS_SITE_PAGES, adsUrl } from "@/lib/ads-site/site";
import { AD_TOPIC_SLUGS } from "@/lib/ads-site/topic-slugs";

/**
 * ad.frenzsave.com/sitemap.xml — every public page of the ad site (lib/ads-site/site.ts ADS_SITE_PAGES), regenerated
 * hourly so <lastmod> follows the hourly price refresh. The main site's sitemap no longer lists /advertise.
 */
export const revalidate = 3600;

export function GET() {
  const lastmod = new Date().toISOString();
  // the menu pages, then every keyword page (lib/ads-site/topics.ts)
  const pages = [...ADS_SITE_PAGES, ...AD_TOPIC_SLUGS.map((s) => ({ path: `/${s}`, priority: 0.7 }))];
  const urls = pages.map((p) => `  <url>\n    <loc>${adsUrl(p.path)}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${p.path === "/contact" ? "monthly" : "daily"}</changefreq>\n    <priority>${p.priority.toFixed(1)}</priority>\n  </url>`);
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8" } });
}
