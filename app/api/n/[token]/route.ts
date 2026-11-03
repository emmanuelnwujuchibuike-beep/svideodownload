import { NextResponse } from "next/server";

import { recordClick } from "@/lib/notifications/campaigns/click";
import { clientId, trackLimiter } from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/n/<send id>.<signature> — an engagement email's button (Phase 3, 2026-11-03; lib/notifications/campaigns/click.ts).
 *
 * No sign-in: the signature IS the authority, and all it can do is stamp that one send's `clicked_at` (once) and
 * send the browser to the in-app page the server derives for it. The destination never comes from the request, so
 * this is not an open redirect. A bad or forged link goes to the home page and changes nothing. Rate-limited per
 * client like the unsubscribe link; nothing about the member is logged or echoed.
 */
const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { success } = await trackLimiter.limit(`nclick:${clientId(request.headers)}`);
  // over the limit: nothing is read or recorded — the browser goes to the home page
  const out = success ? await recordClick(token).catch(() => ({ to: "/", recorded: false })) : { to: "/", recorded: false };
  return NextResponse.redirect(`${SITE_URL}${out.to}`, { status: 302, headers: HEADERS });
}
