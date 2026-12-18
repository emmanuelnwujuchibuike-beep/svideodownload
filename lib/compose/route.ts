import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

import { composeLimiter, type Limiter } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestSupabase } from "@/lib/supabase/request-client";

import { ComposeError } from "./server";

/**
 * The one wrapper every /api/compose route runs through: a signed-in member (website cookie or app Bearer), a rate limit, the service-role client, and
 * refusals turned into `{ error: code, message }` in plain words. An unexpected failure is logged and answered with one
 * generic line, never the internal error.
 */
export async function composeRoute(
  request: Request,
  handler: (ctx: { db: SupabaseClient; userId: string; body: Record<string, unknown>; url: URL }) => Promise<unknown>,
  opts: { limiter?: Limiter; bucket?: string } = {},
): Promise<NextResponse> {
  // the website's cookie or the app's Bearer sign-in (lib/supabase/request-client)
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "sign_in", message: "Sign in to post." }, { status: 401 });
  const gate = await (opts.limiter ?? composeLimiter).limit(`compose:${opts.bucket ?? "any"}:${user.id}`);
  if (!gate.success) return NextResponse.json({ error: "rate_limited", message: "You're doing that a lot. Try again in a little while." }, { status: 429 });

  let body: Record<string, unknown> = {};
  if (request.method !== "GET" && request.method !== "DELETE") {
    try {
      const parsed: unknown = await request.json();
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "bad_request", message: "Invalid request." }, { status: 400 });
    }
  }
  try {
    const result = await handler({ db: createAdminClient(), userId: user.id, body, url: new URL(request.url) });
    return NextResponse.json(result ?? { ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof ComposeError) return NextResponse.json({ error: e.code, message: e.message }, { status: e.status, headers: { "cache-control": "no-store" } });
    console.error("[compose] route failed", { path: new URL(request.url).pathname, error: String(e).slice(0, 300) });
    return NextResponse.json({ error: "server", message: "Something went wrong. Your post is saved — try again." }, { status: 500 });
  }
}

export const str = (v: unknown, max = 200): string => (typeof v === "string" ? v.slice(0, max) : "");
export const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
export const uuidOk = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
