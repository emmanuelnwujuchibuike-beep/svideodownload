import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

import { needsMfaStepUp } from "@/lib/auth/mfa";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Magic-link / email confirmation via `token_hash` + `verifyOtp`. Unlike the
 * PKCE `?code=` callback, this does NOT depend on a verifier cookie, so it works
 * even when the email is opened in a different browser (e.g. an email app's
 * in-app browser) — the most reliable flow for SSR magic links.
 *
 * Point the Supabase "Magic Link" email template at:
 *   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/account
 */
/** Whether the signed-in member has picked a username. A failed read counts as yes — never block sign-in on it. */
async function hasHandle(supabase: Awaited<ReturnType<typeof createClient>>): Promise<boolean> {
  try {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return true;
    const { data, error } = await supabase.from("profiles").select("handle").eq("id", u.user.id).maybeSingle();
    if (error) return true;
    return !!(data as { handle?: string | null } | null)?.handle;
  } catch {
    return true;
  }
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = searchParams.get("next") || "/account";

  if (tokenHash && type) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    });
    if (!error) {
      if (await needsMfaStepUp(supabase)) {
        return NextResponse.redirect(`${origin}/login/mfa-challenge?next=${encodeURIComponent(next)}`);
      }
      /*
        🔴 NO ACCOUNT WITHOUT A USERNAME (owner, 2026-12-10: "make users set up username before signup — I don't want to see
        anything like member after sign up without username"). A member with no handle yet goes to /welcome first, whatever
        `next` says; the app's pages send them back there too (WelcomeGuard in app/(app)/layout.tsx).
      */
      const res = NextResponse.redirect(`${origin}${(await hasHandle(supabase)) ? next : "/welcome"}`);
      // Read once by boot-splash.tsx's inline script, then cleared — forces
      // the colored boot logo to show on this one load even if this browser
      // session already booted once (e.g. sign-out then sign back in).
      res.cookies.set("frenz_just_signed_in", "1", { maxAge: 30, path: "/" });
      return res;
    }
  }

  return NextResponse.redirect(`${origin}/login?error=confirm`);
}
