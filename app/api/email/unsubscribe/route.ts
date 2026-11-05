import { NextResponse } from "next/server";

import { parseUnsubscribeScope, TOKEN_RE, unsubscribeWithToken } from "@/lib/email/consent";
import { clientId, trackLimiter } from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One-click unsubscribe from OPTIONAL email (Frenzsave Part 11, 0253; lib/email/consent.ts).
 *
 *   GET  never changes anything. Link scanners, previews and prefetchers open links; opening one
 *        must not unsubscribe anyone. It sends the browser to /unsubscribe, which asks first.
 *   POST turns optional email off for the token's member — from the page's button, or from a mail
 *        client's RFC 8058 one-click (body "List-Unsubscribe=One-Click", the token in the URL that
 *        the List-Unsubscribe header named). Idempotent: a second POST is the same answer.
 *
 * Phase 3 (2026-11-03): a marketing email's link adds `s=marketing` and turns off product updates ONLY; a
 * link without `s` (every email sent before, every other optional email) still turns off all optional email.
 *
 * No sign-in: the token IS the authority, and it can only switch email off. The answer
 * never names the member or the address, and an unknown token reads exactly like a malformed one.
 * The token is never logged.
 */

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
const page = (q: string) => NextResponse.redirect(`${SITE_URL}/unsubscribe${q}`, { status: 303, headers: HEADERS });

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const t = params.get("t") ?? "";
  // Phase 3: a marketing email's link carries s=marketing; anything else that isn't a known scope is "not valid"
  const scope = parseUnsubscribeScope(params.get("s"));
  // only a well-formed token (and a known scope) travels on; anything else lands on the plain "not valid" page
  if (!TOKEN_RE.test(t) || !scope) return page("?state=invalid");
  return page(`?t=${t}${scope === "marketing" ? "&s=marketing" : ""}`);
}

export async function POST(request: Request) {
  const { success } = await trackLimiter.limit(`unsubscribe:${clientId(request.headers)}`);
  if (!success) return NextResponse.json({ error: "Too many requests." }, { status: 429, headers: HEADERS });

  const form = await request.formData().catch(() => null);
  const oneClick = form?.get("List-Unsubscribe") === "One-Click";
  const params = new URL(request.url).searchParams;
  const raw = params.get("t") ?? form?.get("t");
  // the scope from the URL (a mail client's one-click posts to the List-Unsubscribe URL) or the page's form; absent = all optional email, as every legacy link
  const scope = params.get("s") ?? form?.get("s") ?? null;
  const out = await unsubscribeWithToken(typeof raw === "string" ? raw : null, undefined, typeof scope === "string" ? scope : null);

  // a mail client's one-click: a status, no page
  if (oneClick) return new NextResponse(out.ok ? "Unsubscribed." : "This link isn't valid.", { status: out.ok ? 200 : 400, headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" } });
  if (out.ok) return page(scope === "marketing" ? "?state=done_marketing" : "?state=done");
  return page(out.reason === "invalid" ? "?state=invalid" : "?state=error");
}
