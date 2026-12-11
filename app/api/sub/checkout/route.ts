import { NextResponse } from "next/server";
import { z } from "zod";

import { parseXrefCookie, XREF_COOKIE } from "@/lib/exclusive-affiliate/link";
import { claimClicks } from "@/lib/exclusive-affiliate/server";
import { africaCheckout } from "@/lib/payments/region";
import { trackLimiter } from "@/lib/rate-limit";
import { startSubCheckout } from "@/lib/sub/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 0277: the browser names an OPTION (a duration and, optionally, a promotion) — never an amount; the server prices it
const body = z.object({ creatorId: z.string().uuid(), returnPath: z.string().max(300), months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]).optional(), promotionId: z.string().uuid().nullable().optional(), region: z.string().max(10).optional(), provider: z.string().max(20).optional(), xref: z.string().uuid().nullable().optional() }).strict();

/** POST — open (or reuse) a checkout for a SUB: Korapay, for a member in Africa (2026-12-11 — the pick is checked against the device's own location; the rest of the world pays from the wallet). The price and fee are the server's; access comes only from the provider's verified charge. */
export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sign in to subscribe." }, { status: 401 });
  const { success } = await trackLimiter.limit(`sub-checkout:${user.id}`);
  if (!success) return NextResponse.json({ ok: false, error: "Too many requests." }, { status: 429 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  const where = africaCheckout(req.headers, parsed.data.region);
  if (!where.ok) return NextResponse.json({ ok: false, error: where.error, code: where.code }, { status: where.status });
  /*
    0318 (Exclusive affiliate programme, spec F): the affiliate click this member arrived through — the httpOnly cookie
    from /x/<code>, and the `xref` the landing URL carried for a browser that doesn't share cookies — is attributed to
    them in the database BEFORE the payment opens, so a login redirect or another browser at payment time can't lose it.
    The database validates each id (exists, within the window, never self-referral; a converted pair never moves).
    Fail-open: attribution never blocks or changes a checkout, its price or its fee.
  */
  const cookieIds = parseXrefCookie(req.headers.get("cookie")?.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${XREF_COOKIE}=`))?.slice(XREF_COOKIE.length + 1));
  const xrefIds = parsed.data.xref ? [...cookieIds, parsed.data.xref] : cookieIds;
  if (xrefIds.length) await claimClicks(user.id, xrefIds).catch(() => 0);
  const out = await startSubCheckout({ subscriberId: user.id, email: user.email ?? "", creatorId: parsed.data.creatorId, returnPath: parsed.data.returnPath, months: parsed.data.months, promotionId: parsed.data.promotionId ?? null, africaCountry: where.country });
  return out.ok ? NextResponse.json(out, { headers: { "Cache-Control": "private, no-store" } }) : NextResponse.json({ ok: false, error: out.error }, { status: out.status });
}
