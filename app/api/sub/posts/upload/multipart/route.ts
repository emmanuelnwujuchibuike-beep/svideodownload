import { NextResponse } from "next/server";
import { z } from "zod";

import { trackLimiter } from "@/lib/rate-limit";
import { subMultipartAbort, subMultipartComplete, subMultipartStart } from "@/lib/sub/posts";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), ext: z.string().max(8), size: z.number(), contentType: z.string().max(60).optional() }).strict(),
  z.object({ action: z.literal("complete"), key: z.string().max(200), uploadId: z.string().max(1024), parts: z.number().int() }).strict(),
  z.object({ action: z.literal("abort"), key: z.string().max(200), uploadId: z.string().max(1024) }).strict(),
]);

/**
 * POST — a big exclusive video in pieces (owner, 2026-11-01: up to "20 minutes"): start (signed links for every piece,
 * into the creator's own folder of the PRIVATE bucket), complete (from storage's own list of pieces) or abort. The bytes
 * go from the browser straight to storage; the finished file is checked again before anything is posted.
 */
export async function POST(req: Request) {
  // cookie on the website, Bearer in the native app
  const { user } = await getRequestSupabase(req);
  const headers = { "Cache-Control": "private, no-store" };
  if (!user) return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401, headers });
  const { success } = await trackLimiter.limit(`sub-upload:${user.id}`);
  if (!success) return NextResponse.json({ ok: false, error: "Too many requests." }, { status: 429, headers });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400, headers });
  const b = parsed.data;
  const out =
    b.action === "start"
      ? await subMultipartStart(user.id, b.ext, b.size, b.contentType)
      : b.action === "complete"
        ? await subMultipartComplete(user.id, b.key, b.uploadId, b.parts)
        : await subMultipartAbort(user.id, b.key, b.uploadId);
  return out.ok ? NextResponse.json(out, { headers }) : NextResponse.json({ ok: false, error: out.error }, { status: out.status, headers });
}
