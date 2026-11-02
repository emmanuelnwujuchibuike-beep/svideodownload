import { NextResponse } from "next/server";

import { alertAdminsOfSignIn, alreadyNotified, SIGNIN_NOTIFIED_COOKIE } from "@/lib/auth/notify-signin";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/notify-signin — called by the client the moment a sign-in
 * completes. Reads the just-established session, gathers the user's details + geo
 * + device, and alerts every admin by push + email. Deduped by a 1-hour cookie so a
 * re-mount or a repeated call never spams. Always answers ok (best-effort).
 */
export async function POST(request: Request) {
  // Dedup: one alert per sign-in, not per page.
  if (alreadyNotified(request.headers.get("cookie"))) {
    return NextResponse.json({ ok: true, skipped: true });
  }
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: false }, { status: 401 });

    await alertAdminsOfSignIn(user, request.headers);

    const res = NextResponse.json({ ok: true });
    res.cookies.set(SIGNIN_NOTIFIED_COOKIE, "1", { maxAge: 60 * 60, path: "/" });
    return res;
  } catch {
    return NextResponse.json({ ok: false });
  }
}
