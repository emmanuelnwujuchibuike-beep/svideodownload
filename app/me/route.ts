import { NextResponse } from "next/server";

import { profilePath } from "@/lib/social/profile-url";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
  "/me" — the signed-in member's OWN profile (owner 2026-12-01: "make signed in users land in profile page not feed
  page"). Where a member lands after signing in and after finishing onboarding, when nothing else was asked for.
  Signed out → the signed-out Profile tab; signed in without a handle yet → onboarding.
*/
export async function GET(request: Request) {
  const to = (path: string) => NextResponse.redirect(new URL(path, request.url), { headers: { "Cache-Control": "private, no-store" } });
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return to("/profile");
    const { data } = await supabase.from("profiles").select("handle").eq("id", user.id).maybeSingle();
    const handle = (data as { handle?: string | null } | null)?.handle;
    return to(handle ? profilePath(handle) : "/welcome");
  } catch {
    return to("/profile");
  }
}
