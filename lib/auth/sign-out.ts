"use client";

import { getClient } from "@/lib/supabase/client-lazy";

import { clearAiBalanceCache } from "@/lib/ai/balance-cache";
import { clearAiViewCache } from "@/lib/ai/view-cache";
import { clearCharacterReplaceBalanceCache } from "@/lib/ai/character-replace/client";
import { clearAiEntitlementCache } from "@/lib/ai/entitlement-cache";
import { clearAiFreeAccessCache } from "@/lib/ai/free-access-cache";
import { clearAiHistoryCache } from "@/lib/ai/history-cache";
import { forgetAiDeviceData } from "@/lib/ai/device-keys";

import { clearInboxCache } from "@/lib/social/inbox-cache";
import { clearStoryCaches } from "@/lib/social/story-cache";

import { clearIdentity } from "./identity-cache";

/**
 * Robust, client-first sign-out.
 *
 * The server form POST alone left this device (owner, 2026-07-22, admin account
 * on a laptop) still showing the avatar + plan-gated UI after "sign out": the
 * browser Supabase client's `sb-*-auth-token` cookie and the painted-identity
 * cache both survived the navigation, so the next render of the landing header
 * still read a live session and `/api/me` still answered "premium". The header
 * deliberately keeps painting the last-known avatar while `user` is null (to
 * avoid a login flash on a transient blip), so a session that isn't actually
 * cleared reads as "never signed out".
 *
 * This clears everything the CLIENT decides "signed in" from, with no dependency
 * on a server round-trip succeeding (sign-out must never hang on one — see
 * app/auth/signout/route.ts):
 *
 *   1. drop the identity cache so the header can't repaint the last face;
 *   2. `signOut({ scope: "local" })` on the browser client — deletes the auth
 *      cookies this client wrote (document.cookie) + any persisted session and
 *      fires SIGNED_OUT, without waiting on Supabase's /logout endpoint;
 *   3. belt-and-braces: expire the cookies server-side too, so the SSR view and
 *      `/api/me` agree — fire-and-forget, we don't follow its redirect;
 *   4. hard navigation home, which resets every in-memory module cache
 *      (useUser's `cachedUser`, useEntitlements' `cache`) so nothing signed-in
 *      survives into the next render.
 */
/*
  🔴 PART 7 §56 (2026-10-07). The service worker keeps up to 80 images by URL
  (public/sw/config.js IMAGE_CACHE) — and an AI result, a DM photo or a private
  post is an image too, under a signed URL. That copy outlived sign-out on a
  shared phone. Dropped here: local only, NOT awaited, no request — a sign-out
  never waits on it (AGENTS.md rule 4). Pages and API answers need nothing:
  only public pages are ever cached, and the API allowlist is empty.
*/
function lockPrivateHistoryBeacon(): void {
  try {
    const body = new Blob([JSON.stringify({ action: "lock" })], { type: "application/json" });
    if (!navigator.sendBeacon?.("/api/history/private", body)) {
      void fetch("/api/history/private", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "lock" }), keepalive: true }).catch(() => undefined);
    }
  } catch {
    /* no network API — the signout response still expires the cookie */
  }
}

function forgetCachedImages(): void {
  try {
    if (typeof caches === "undefined") return;
    void caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith("frenz-img-") || n.startsWith("frenz-avatar-")).map((n) => caches.delete(n))))
      .catch(() => undefined);
  } catch {
    /* Cache Storage blocked — nothing stored */
  }
}

export async function signOutClient(): Promise<void> {
  /*
    Private History locks on sign-out (2026-12-15). A beacon, never awaited: the
    server revokes this browser's unlock and expires its httpOnly cookie, and the
    /auth/signout response below expires that cookie as well, so a lost beacon
    still leaves Private locked. Nothing here waits on it (AGENTS.md rule 4).
  */
  lockPrivateHistoryBeacon();
  clearIdentity();

  /*
    🔴 THE AI HISTORY SNAPSHOT, WHICH IS THIS DEVICE'S NOT THIS ORIGIN'S.

    `localStorage` is per-origin, not per-account, so the last list one member
    saw stays readable by the next person to sign in on the same phone. The
    revalidation replaces it within a moment — but "within a moment" is still a
    frame of somebody else's filenames, and a shared device is the ordinary
    case on the phones this product is used on.

    The 24h TTL bounds it; this closes it. Same reasoning as `clearIdentity`
    above: whatever the browser paints from must not outlive the session that
    put it there.
  */
  clearAiHistoryCache();
  forgetAiDeviceData(); // the on-device AI history + kept playback links (2026-10-06) — keys only, see lib/ai/device-keys.ts
  clearAiBalanceCache(); // the same rule, for the balance snapshot (2026-09-13)
  clearAiViewCache(); // and every AI page's remembered answer (2026-09-27)
  clearAiEntitlementCache(); // and the plan/allowance snapshot (2026-09-13)
  clearAiFreeAccessCache(); // and the complimentary-creations snapshot (2026-10-05)
  clearCharacterReplaceBalanceCache(); // and the Character Replace wallet snapshot (Part 3)
  forgetCachedImages(); // and the service worker's image copies (Part 7 §56, 2026-10-07) — chat faces too: who you talk to
  clearInboxCache(); // and the inbox painted on entry (2026-10-10) — another account must never see it
  clearStoryCaches(); // and the story rings + seen marks (Stories Part 1, 2026-10-26) — whose stories you see, and which you watched

  // Clear the "just signed in" splash cookie so the hard navigation to `/` below
  // can never make BootSplash force its F loader on sign-out (owner, 2026-08-02:
  // "the F loader also shows on sign out, which i don't want"). It's normally a
  // one-shot session cookie the boot script clears, but a sign-out must never
  // depend on that having happened.
  try {
    document.cookie = "frenz_just_signed_in=; Max-Age=0; path=/";
  } catch {
    /* cookies blocked — nothing to clear */
  }

  try {
    await (await getClient()).auth.signOut({ scope: "local" });
  } catch {
    /* the cookie clear + hard nav below still sign this browser out */
  }

  try {
    await fetch("/auth/signout", { method: "POST", redirect: "manual" });
  } catch {
    /* offline — the local sign-out above already cleared this device */
  }

  window.location.assign("/");
}
