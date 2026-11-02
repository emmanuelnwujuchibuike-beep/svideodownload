import { unstable_cache } from "next/cache";

/**
 * Which "Continue with …" buttons the sign-in screen may show.
 *
 * Google is always on (set up 2026-11-01). X is shown only once Supabase can
 * really start an X sign-in — the owner registers the X app separately, and a
 * button that only leads to "provider is not enabled" must never appear (truth
 * rule). Supabase's /auth/v1/settings does NOT report the OAuth 2.0 `x` provider
 * (only the legacy `twitter` flag), so we ask the authorize endpoint itself: a
 * redirect (302 → x.com) means enabled; 400 "provider is not enabled" means not.
 * Cached 5 minutes, so the button appears by itself shortly after the owner
 * saves the X keys in Supabase.
 *
 * Hidden ONLY on Supabase's own "no" (a 4xx answer). When Supabase can't be
 * reached at all — a timeout, a DNS failure, a 5xx (owner, 2026-11-02: the
 * project was paused and the X button vanished from /login) — the button shows,
 * exactly like Google: an outage stops every sign-in alike, so it says nothing
 * about whether X is set up, and the button must not disappear over it.
 */
export interface OAuthButtons {
  google: boolean;
  x: boolean;
}

export async function providerCanStart(provider: string, base = process.env.NEXT_PUBLIC_SUPABASE_URL): Promise<boolean> {
  if (!base) return false;
  try {
    const res = await fetch(`${base}/auth/v1/authorize?provider=${encodeURIComponent(provider)}`, {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    // 3xx → off to x.com (set up); 4xx → Supabase says it isn't enabled; 5xx → Supabase is down, not an answer
    return !(res.status >= 400 && res.status < 500);
  } catch {
    return true;
  }
}

const xEnabled = unstable_cache(() => providerCanStart("x"), ["oauth-provider-x"], { revalidate: 300 });

export async function oauthButtons(): Promise<OAuthButtons> {
  return { google: true, x: await xEnabled().catch(() => false) };
}
