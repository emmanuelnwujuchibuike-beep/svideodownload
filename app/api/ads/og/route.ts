import { NextResponse } from "next/server";
import { z } from "zod";

import { parseOg, type OgData } from "@/lib/more-from-studio/links-model";
import { sourceUrlProblem } from "@/lib/source-url";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/ads/og?cr=<creative id> → { title, description, image, siteName, url }
 *
 * The History viewer's ad card (owner, 2026-11-30: "first right tap on the history ad should show a visit button and
 * title and description with a cover of the website URL og image, all in full screen like the ad does"). The page the
 * ad links to is read for its Open Graph tags.
 *
 * Keyed by the CREATIVE, never by a URL the browser sends: only a validated ad's own destination is ever fetched, so
 * this cannot be used to make the server fetch an arbitrary address. The answer is the same for every visitor, so the
 * CDN holds it for a day — a tap costs a function call only on the first card of the day per creative. Fetched only on
 * that tap, never ahead, so nothing runs while nobody is looking. Any failure answers 404 and the card shows the ad's
 * own headline and media instead.
 */
/*
  Only the top of the page is read: the og: tags live in <head>, and a shop's home page can run past a megabyte (the
  live Carry1st ad's does — 1.16 MB — which the studio-link reader refuses outright as "too large").
*/
const HEAD_BYTES = 400_000;
const UA = "Mozilla/5.0 (compatible; FrenzsaveLinkPreview/1.0)";

async function readOg(url: string): Promise<OgData | null> {
  if (sourceUrlProblem(url)) return null;
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(8_000) });
  // the page the redirects landed on must be public too
  if (!res.ok || !res.body || sourceUrlProblem(res.url || url)) return null;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let html = "";
  while (html.length < HEAD_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    html += decoder.decode(value, { stream: true });
    if (/<\/head>/i.test(html)) break;
  }
  await reader.cancel().catch(() => {});
  const og = parseOg(html, res.url || url);
  return og.title || og.image ? og : null;
}

const CACHE ="public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400";
const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const cr = z.string().uuid().safeParse(new URL(request.url).searchParams.get("cr"));
  if (!cr.success) return NextResponse.json(null, { status: 400, headers: NO_STORE });
  try {
    const { data, error } = await createAdminClient()
      .from("ad_creatives")
      .select("destination_url, url_validation_status")
      .eq("id", cr.data)
      .maybeSingle();
    if (error || !data || data.url_validation_status !== "valid" || !data.destination_url) {
      return NextResponse.json(null, { status: 404, headers: NO_STORE });
    }
    const og = await readOg(data.destination_url as string);
    if (!og) return NextResponse.json(null, { status: 404, headers: NO_STORE });
    return NextResponse.json(
      { title: og.title, description: og.description, image: og.image, siteName: og.siteName, url: data.destination_url },
      { headers: { "Cache-Control": CACHE } },
    );
  } catch {
    return NextResponse.json(null, { status: 404, headers: NO_STORE });
  }
}
