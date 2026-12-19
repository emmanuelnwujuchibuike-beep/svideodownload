import { NextResponse } from "next/server";
import { z } from "zod";

import { parseXrefCookie, XREF_COOKIE } from "@/lib/exclusive-affiliate/link";
import { claimClicks } from "@/lib/exclusive-affiliate/server";
import { trackLimiter } from "@/lib/rate-limit";
import { paySubWithCoins, setSubAutoRenew } from "@/lib/sub/wallet-pay";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// the browser names an OPTION (duration, promotion) and whether to renew from the wallet — never an amount
const body = z.object({ creatorId: z.string().uuid(), months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]).optional(), promotionId: z.string().uuid().nullable().optional(), autoRenew: z.boolean().optional(), xref: z.string().uuid().nullable().optional() }).strict();

/**
 * POST /api/sub/wallet-pay — subscribe to a creator's Exclusive with Frenz Coin (0320). The server prices it (the
 * creator's price + the purchase fee, the same as a card), takes AVAILABLE coins and grants access in one database
 * transaction; nothing is taken if anything is refused. `autoRenew` switches "renew from my wallet" on for this creator.
 */
export async function POST(req: Request) {
  // website cookie or the app's Bearer token
  const { user } = await getRequestSupabase(req);
  if (!user) return NextResponse.json({ ok: false, error: "Sign in to subscribe." }, { status: 401 });
  const { success } = await trackLimiter.limit(`sub-wallet:${user.id}`);
  if (!success) return NextResponse.json({ ok: false, error: "Too many requests." }, { status: 429 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  // 2026-12-11: the wallet is now the Rest-of-the-world rail, so the affiliate click is attributed here exactly as
  // /api/sub/checkout does (before the payment, validated by the database, fail-open, never changing the price)
  const cookieIds = parseXrefCookie(req.headers.get("cookie")?.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${XREF_COOKIE}=`))?.slice(XREF_COOKIE.length + 1));
  const xrefIds = parsed.data.xref ? [...cookieIds, parsed.data.xref] : cookieIds;
  if (xrefIds.length) await claimClicks(user.id, xrefIds).catch(() => 0);
  const out = await paySubWithCoins({ subscriberId: user.id, creatorId: parsed.data.creatorId, months: parsed.data.months, promotionId: parsed.data.promotionId ?? null, source: "member" });
  if (!out.ok) return NextResponse.json({ ok: false, error: out.error, reason: out.reason, neededCents: "neededCents" in out ? out.neededCents : undefined, availableCents: "availableCents" in out ? out.availableCents : undefined }, { status: out.status });
  // the renewal switch is a preference: saving it never undoes the payment
  const autoRenew = parsed.data.autoRenew === true ? (await setSubAutoRenew(user.id, parsed.data.creatorId, true)).ok : false;
  return NextResponse.json({ ok: true, periodEnd: out.periodEnd, balanceCents: out.balanceCents, totalCents: out.totalCents, autoRenew }, { headers: { "Cache-Control": "private, no-store" } });
}
