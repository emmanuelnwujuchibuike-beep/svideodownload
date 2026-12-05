import { listCreatorHandles } from "@/lib/social-site/data";
import { creatorPath, socialUrl } from "@/lib/social-site/site";
import { KEYWORD_HUB, SOCIAL_KEYWORD_SLUGS } from "@/lib/social-site/keyword-slugs";

/**
 * me.frenzsave.com/sitemap.xml — the overview, Explore, and a page per creator who is public, allows search engines
 * and has at least one follower (most followed first, up to 1,000). Rebuilt hourly from the live app.
 */
export const revalidate = 3600;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function GET() {
  const handles = await listCreatorHandles(1000);
  const locs = [socialUrl("/"), socialUrl("/explore"), socialUrl(KEYWORD_HUB), ...SOCIAL_KEYWORD_SLUGS.map((k) => socialUrl(`/${k}`)), ...handles.map((h) => socialUrl(creatorPath(h)))];
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${locs.map((l) => `  <url><loc>${esc(l)}</loc></url>`).join("\n")}
</urlset>
`;
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8" } });
}
