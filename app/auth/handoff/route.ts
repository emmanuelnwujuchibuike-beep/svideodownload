import { NextResponse } from "next/server";

import { needsMfaStepUp } from "@/lib/auth/mfa";
import { redeemHandoff } from "@/lib/auth/web-handoff";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /auth/handoff?t= — the app's one-time link (lib/auth/web-handoff.ts). Signs this browser in as the member who
 * asked, then lands on the exact page they were going to (add Frenz Coins, ad campaigns, AI usage, a creator's
 * Subscribe). The sign-in is a magic-link token made here and checked here, never sent anywhere; the link works once.
 *
 * A used or expired link can't sign anyone in: it goes to the sign-in page, with the page kept as `next`.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = url.origin;
  const go = (path: string) => {
    const res = NextResponse.redirect(`${origin}${path}`);
    // the token is in this URL: never cached, never sent on as a referrer
    res.headers.set("Cache-Control", "no-store");
    res.headers.set("Referrer-Policy", "no-referrer");
    return res;
  };

  const handoff = await redeemHandoff(url.searchParams.get("t"));
  if (!handoff) return go("/login");
  const next = handoff.path;
  const toLogin = () => go(`/login?next=${encodeURIComponent(next)}`);

  try {
    const admin = createAdminClient();
    const { data: found } = await admin.auth.admin.getUserById(handoff.userId);
    const email = found.user?.email;
    if (!email) return toLogin();

    const supabase = await createClient();
    // already signed in here as the same member: straight to the page
    const { data: current } = await supabase.auth.getUser();
    if (current.user?.id !== handoff.userId) {
      const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
      const tokenHash = link.data.properties?.hashed_token;
      if (link.error || !tokenHash) return toLogin();
      const { error } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
      if (error) return toLogin();
    }
    // an account with two-step sign-in still answers its code, as on every other sign-in
    if (await needsMfaStepUp(supabase)) return go(`/login/mfa-challenge?next=${encodeURIComponent(next)}`);
    return go(next);
  } catch {
    return toLogin();
  }
}
