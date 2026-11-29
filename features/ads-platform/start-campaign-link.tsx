"use client";

import { Megaphone } from "lucide-react";
import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";

import { storedRefCode } from "@/features/ads-platform/referral-capture";
import { TapOnceLink } from "@/features/ui/tap-once-link";
import { hasAuthCookie } from "@/lib/auth/has-auth-cookie";

/**
 * "Start a campaign" on /advertise (owner, 2026-11-29: "this start campaign from a referral link should open the sign
 * modal for users who haven't signed in just like how anonymous second Download does, the same modal. So it still
 * tracks the referral code through signing then after sign in, it opens the list of ad slots to choose and set up
 * from").
 *
 *   · A visitor who came through a creator's referral link (?ref=, saved on the device by ReferralCapture) and is not
 *     signed in: the tap opens the SAME sign-in sheet as a guest's second download (GuestSignInPrompt — Google / X /
 *     email code, right here). Its `next` is /advertise/create?ref=CODE, so every way of signing in lands on the ad
 *     slots with the code in the address too; the code also stays saved on the device, and the wizard sends it when the
 *     campaign is submitted (attachReferral).
 *   · Everyone else: the link as before — exploring formats and prices needs no account.
 *
 * Whether they are signed in is read from the auth cookie, with no request (lib/auth/has-auth-cookie.ts); the sheet is
 * a dynamic import, fetched only on that tap.
 */
const GuestSignInPrompt = dynamic(() => import("@/features/downloads/guest-sign-in-prompt").then((m) => m.GuestSignInPrompt), { ssr: false });

export const CREATE_PATH = "/advertise/create";

/** Where the referred visitor lands after signing in: the ad slots, the code carried along. */
export function createPathFor(code: string | null): string {
  return code ? `${CREATE_PATH}?ref=${encodeURIComponent(code)}` : CREATE_PATH;
}

export function StartCampaignLink({ className, children }: { className?: string; children: ReactNode }) {
  const [askFor, setAskFor] = useState<string | null>(null);

  return (
    <>
      {/* capture phase: decided before the link navigates (TapOnceLink honours a cancelled tap) */}
      <span
        className="contents"
        onClickCapture={(e) => {
          const code = storedRefCode();
          if (!code || hasAuthCookie()) return;
          e.preventDefault();
          setAskFor(createPathFor(code));
        }}
      >
        <TapOnceLink href={CREATE_PATH} prefetch={false} className={className}>
          {children}
        </TapOnceLink>
      </span>
      {askFor ? (
        <GuestSignInPrompt
          next={askFor}
          onClose={() => setAskFor(null)}
          icon={<Megaphone className="h-6 w-6" />}
          title="Sign in to start your campaign"
          body="Sign up or log in to set up your ad on Frenzsave. It takes a minute, and you'll go straight to choosing your ad slot."
        />
      ) : null}
    </>
  );
}
