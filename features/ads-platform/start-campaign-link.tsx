"use client";

import { Megaphone } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { cleanRefCode } from "@/lib/ads-platform/referral-rules";
import { hasAuthCookie } from "@/lib/auth/has-auth-cookie";

/**
 * A referred visitor signs in first (owner, 2026-11-29: "this start campaign from a referral link should open the sign
 * modal for users who haven't signed in just like how anonymous second Download does, the same modal. So it still
 * tracks the referral code through signing then after sign in, it opens the list of ad slots to choose and set up
 * from").
 *
 * Since 2026-12-04 the Advertise pages live on ad.frenzsave.com, whose sign-in cookie is not frenzsave.com's — so the
 * sheet can't open there. Its "Create a campaign" link brings the code here instead (features/ads-site/ref-carry.tsx:
 * /advertise/create?ref=CODE), and this page opens the SAME sign-in sheet as a guest's second download (Google / X /
 * email code). Its `next` is /advertise/create?ref=CODE, so every way of signing in lands back on the ad slots with the
 * code in the address; ReferralCapture saves it on the device and the wizard sends it with the campaign.
 *
 * Only for a visitor who arrived with a code and is signed out — read from the address and the auth cookie, with no
 * request (lib/auth/has-auth-cookie.ts). Closing the sheet leaves them exploring, as any guest can. The sheet is a
 * dynamic import, fetched only when it opens.
 */
const GuestSignInPrompt = dynamic(() => import("@/features/downloads/guest-sign-in-prompt").then((m) => m.GuestSignInPrompt), { ssr: false });

export const CREATE_PATH = "/advertise/create";

/** Where the referred visitor lands after signing in: the ad slots, the code carried along. */
export function createPathFor(code: string | null): string {
  return code ? `${CREATE_PATH}?ref=${encodeURIComponent(code)}` : CREATE_PATH;
}

export function ReferredSignIn() {
  const [askFor, setAskFor] = useState<string | null>(null);

  useEffect(() => {
    const code = cleanRefCode(new URLSearchParams(window.location.search).get("ref"));
    if (!code || hasAuthCookie()) return;
    setAskFor(createPathFor(code));
  }, []);

  return askFor ? (
    <GuestSignInPrompt
      next={askFor}
      onClose={() => setAskFor(null)}
      icon={<Megaphone className="h-6 w-6" />}
      title="Sign in to start your campaign"
      body="Sign up or log in to set up your ad on Frenzsave. It takes a minute, and you'll go straight to choosing your ad slot."
    />
  ) : null;
}
