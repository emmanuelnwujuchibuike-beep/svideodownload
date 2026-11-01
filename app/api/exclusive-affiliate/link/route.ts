import { NextResponse } from "next/server";
import { z } from "zod";

import { creatorLinkFor } from "@/lib/exclusive-affiliate/server";
import { trackLimiter } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ handle: z.string().trim().min(1).max(40) }).strict();

/** POST { handle } — the session affiliate's link for another creator's Exclusive (only creators who opted in, D1). */
export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const { success } = await trackLimiter.limit(`xaff-link:${user.id}`);
  if (!success) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a creator's @handle." }, { status: 400 });
  const out = await creatorLinkFor(user.id, parsed.data.handle);
  return out.ok ? NextResponse.json(out, { headers: { "cache-control": "private, no-store" } }) : NextResponse.json({ error: out.error, reason: out.reason }, { status: out.status });
}
