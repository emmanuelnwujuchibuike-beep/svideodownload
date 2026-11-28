import { NextResponse } from "next/server";

import { oauthButtons } from "@/lib/auth/oauth-providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/auth/providers — which "Continue with …" buttons may show, for the sign-up prompt on a guest's second
 * download (owner, 2026-11-28: sign in right there, without going to another page). The same answer /login renders
 * (lib/auth/oauth-providers.ts): X only once Supabase can really start an X sign-in. Asked only when the prompt
 * opens (a real tap). The answer itself is cached on the server for five minutes (oauthButtons), so the response is
 * left to the site-wide no-store rule for /api.
 */
export async function GET() {
  const buttons = await oauthButtons();
  return NextResponse.json(buttons);
}
