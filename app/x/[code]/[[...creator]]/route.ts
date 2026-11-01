import { NextResponse } from "next/server";

import { parseXrefCookie, withXref, withXrefParam, XREF_COOKIE, XREF_COOKIE_MAX_AGE } from "@/lib/exclusive-affiliate/link";
import { recordClick } from "@/lib/exclusive-affiliate/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /x/<code>            → the affiliate's own Exclusive (their profile, Exclusive tab)
 * GET /x/<code>/<handle>   → that creator's Exclusive, if they opted in to affiliate promotion
 *
 * The database decides whether the click counts (approved affiliate, programme on, creator opted in, not the affiliate
 * themselves) and, for a signed-in visitor, attributes it at once. The browser gets only the click's random id: in an
 * httpOnly cookie (survives the login redirect) and in the landing URL (survives a browser that doesn't share cookies,
 * such as an installed iOS app). An unknown or paused link still lands somewhere useful and tracks nothing.
 */
export async function GET(request: Request, { params }: { params: Promise<{ code: string; creator?: string[] }> }) {
  const { code, creator } = await params;
  const origin = new URL(request.url).origin;
  if (creator && creator.length > 1) return NextResponse.redirect(`${origin}/`, 307);
  const handle = creator?.[0] ?? null;
  let visitorId: string | null = null;
  try {
    const supabase = await createClient();
    visitorId = (await supabase.auth.getUser()).data.user?.id ?? null;
  } catch {
    visitorId = null;
  }
  const out = await recordClick(String(code ?? "").toLowerCase(), handle, visitorId).catch(() => ({ destination: "/", clickId: null as string | null }));
  const res = NextResponse.redirect(`${origin}${withXrefParam(out.destination, out.clickId)}`, 307);
  if (out.clickId) {
    const cookieHeader = request.headers.get("cookie") ?? "";
    const existing = cookieHeader
      .split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${XREF_COOKIE}=`))
      ?.slice(XREF_COOKIE.length + 1);
    res.cookies.set(XREF_COOKIE, withXref(parseXrefCookie(existing).join("."), out.clickId), { maxAge: XREF_COOKIE_MAX_AGE, path: "/", httpOnly: true, sameSite: "lax", secure: true });
  }
  res.headers.set("cache-control", "no-store");
  res.headers.set("x-robots-tag", "noindex");
  return res;
}
