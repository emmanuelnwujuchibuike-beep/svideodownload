"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useEntitlements } from "@/features/auth/use-entitlements";

/**
 * A member who hasn't picked a handle yet goes to /welcome — decided in the browser, because /downloads is a static
 * page served from the CDN (2026-11-02, owner: "make /downloads lighter so members keep the speed"). It used to be a
 * server redirect after a Supabase sign-in check and a profile read on every visit.
 *
 * Rides the `/api/me` read every member's chrome already makes (useEntitlements shares one request), so it costs no
 * request of its own. Fails open: `needsHandle` is true only when the profile read answered with no handle, so an
 * outage or a failed fetch leaves the member on the page. Not a security check — /welcome guards itself.
 */
export function WelcomeGuard() {
  const { ready, needsHandle } = useEntitlements();
  const router = useRouter();
  useEffect(() => {
    if (ready && needsHandle) router.replace("/welcome");
  }, [ready, needsHandle, router]);
  return null;
}
