import type { EmailOtpType } from "@supabase/supabase-js";
import { after, NextResponse } from "next/server";

import { needsMfaStepUp } from "@/lib/auth/mfa";
import { alertAdminsOfSignIn, alreadyNotified, SIGNIN_NOTIFIED_COOKIE } from "@/lib/auth/notify-signin";
import { getLandingSettings } from "@/lib/landing/settings";
import { claimReferral, REF_COOKIE, REF_PENDING_COOKIE } from "@/lib/referrals/server";
import { createClient } from "@/lib/supabase/server";
import { afterSignIn } from "@/lib/auth/safe-next";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * OAuth (Google) + magic-link callback. Handles BOTH flows so the link works regardless
 * of how the Supabase email template is configured:
 *   - PKCE:        ?code=...            → exchangeCodeForSession
 *   - token_hash:  ?token_hash=&type=   → verifyOtp (works across devices)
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
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  // only a same-site path: "@evil.com" here once made `${origin}${next}` another host
  // owner 2026-12-01: Google / email-link sign-in lands on the profile too (or the task that asked for it)
  const next = afterSignIn(searchParams.get("next"));

  // Supabase can redirect here with an explicit error (expired/used link).
  const errDesc = searchParams.get("error_description") || searchParams.get("error");

  if (code || (tokenHash && type)) {
    const supabase = await createClient();
    const { data, error } = code
      ? await supabase.auth.exchangeCodeForSession(code)
      : await supabase.auth.verifyOtp({ type: type!, token_hash: tokenHash! });
    // The exchange already returns the signed-in user — no second Auth round trip.
    const signedIn = data.user ?? data.session?.user ?? null;
    if (!error) {
      // MFA step-up gate (Part 11a): accounts with a verified 2FA factor
      // land on the code challenge instead of `next` until they clear it.
      // Accounts without MFA enrolled are completely unaffected.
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
      /*
        Google and email-link sign-ins finish HERE, never in the page, so the
        admin sign-in alert the page sends for code/password sign-ins is sent
        from here — after the redirect is answered, so it never slows sign-in.
      */
      const cookieHeader = request.headers.get("cookie");
      if (signedIn && !alreadyNotified(cookieHeader)) {
        const user = signedIn;
        const headers = new Headers(request.headers);
        after(() =>
          alertAdminsOfSignIn(user, headers).catch((e) =>
            console.error("[auth/callback] sign-in alert failed", { error: String(e).slice(0, 200) }),
          ),
        );
        res.cookies.set(SIGNIN_NOTIFIED_COOKIE, "1", { maxAge: 60 * 60, path: "/" });
      }
      /*
        0187: arrived through a share link? The token becomes an attribution
        now — only a NEW account, never self (lib/referrals/server.ts). It
        never blocks the sign-in: any failure is logged and the member goes on.
      */
      const refToken = cookieHeader?.match(/(?:^|;\s*)frenz_ref=([^;]+)/)?.[1];
      if (refToken) {
        try {
          if (signedIn) {
            const settings = await getLandingSettings();
            await claimReferral(signedIn.id, decodeURIComponent(refToken), settings.frenzRewards.attribution.windowDays);
          }
        } catch (e) {
          console.error("[auth/callback] referral claim failed", { error: String(e).slice(0, 200) });
        }
        res.cookies.set(REF_COOKIE, "", { maxAge: 0, path: "/" });
        res.cookies.set(REF_PENDING_COOKIE, "", { maxAge: 0, path: "/" });
      }
      return res;
    }
  }

  const reason = errDesc ? `&reason=${encodeURIComponent(errDesc)}` : "";
  return NextResponse.redirect(`${origin}/login?error=callback${reason}`);
}
