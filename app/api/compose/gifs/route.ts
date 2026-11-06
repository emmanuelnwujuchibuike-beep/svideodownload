import { getCached } from "@/lib/cache";
import { composeRoute, str, uuidOk } from "@/lib/compose/route";
import { addServerMedia, ComposeError } from "@/lib/compose/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * /api/compose/gifs — GIF search from GIPHY, server-side only (GIPHY_API_KEY never reaches the browser).
 *
 * GET  ?q=                 search (nothing typed: trending), cached 10 minutes. Previews are GIPHY's small renditions.
 * POST { draftId, gifId }  add one to the draft: the GIF is COPIED into our own storage first, so the post never makes
 *                          its viewers' browsers fetch from GIPHY.
 */
const MAX_GIF_BYTES = 8 * 1024 * 1024;
type Img = { url?: string; width?: string; height?: string; size?: string; webp?: string };
type Gif = { id: string; title?: string; images?: Record<string, Img> };

export function GET(request: Request) {
  return composeRoute(
    request,
    async ({ url }) => {
      const key = process.env.GIPHY_API_KEY?.trim();
      if (!key) return { configured: false, results: [] };
      const q = (url.searchParams.get("q") ?? "").trim().slice(0, 50);
      const results = await getCached(`compose:gif:${q.toLowerCase() || "~trending"}`, 600, async () => {
        const api = q
          ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&limit=24&rating=pg-13`
          : `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(key)}&limit=24&rating=pg-13`;
        const res = await fetch(api, { signal: AbortSignal.timeout(5000) }).catch(() => null);
        if (!res?.ok) return [];
        const j = (await res.json().catch(() => null)) as { data?: Gif[] } | null;
        return (j?.data ?? []).flatMap((g) => {
          const p = g.images?.fixed_width_small ?? g.images?.fixed_width;
          return p?.url ? [{ id: g.id, title: (g.title ?? "").slice(0, 80), preview: p.webp ?? p.url, width: Number(p.width) || null, height: Number(p.height) || null }] : [];
        });
      });
      return { configured: true, results, attribution: "Powered by GIPHY" };
    },
    { bucket: "search" },
  );
}

export function POST(request: Request) {
  return composeRoute(request, async ({ db, userId, body }) => {
    const key = process.env.GIPHY_API_KEY?.trim();
    if (!key) throw new ComposeError("unavailable", 503, "GIF search isn't set up yet.");
    if (!uuidOk(body.draftId)) throw new ComposeError("bad_request", 400, "Invalid draft.");
    const gifId = str(body.gifId, 40);
    if (!/^[A-Za-z0-9]{4,40}$/.test(gifId)) throw new ComposeError("bad_request", 400, "Invalid GIF.");
    const meta = await fetch(`https://api.giphy.com/v1/gifs/${gifId}?api_key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
    const g = meta?.ok ? (((await meta.json().catch(() => null)) as { data?: Gif } | null)?.data ?? null) : null;
    const pick = g?.images?.downsized_medium ?? g?.images?.downsized ?? g?.images?.original;
    // only GIPHY's own media host: a URL from the answer is still never fetched blindly
    if (!pick?.url || !/^https:\/\/media\d*\.giphy\.com\//.test(pick.url)) throw new ComposeError("not_found", 404, "That GIF isn't available.");
    if (Number(pick.size) > MAX_GIF_BYTES) throw new ComposeError("bad_file", 400, "That GIF is too big. Pick another.");
    const res = await fetch(pick.url, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    const bytes = res?.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    if (!bytes || bytes.byteLength > MAX_GIF_BYTES) throw new ComposeError("not_found", 404, "That GIF couldn't be added. Try another.");
    return {
      media: await addServerMedia(db, userId, body.draftId, { kind: "gif", mime: "image/gif", bytes, width: Number(pick.width) || null, height: Number(pick.height) || null }),
    };
  });
}
