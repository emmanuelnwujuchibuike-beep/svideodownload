"use client";

import { Heart } from "lucide-react";
import dynamic from "next/dynamic";
import { useState, type ReactNode, type SyntheticEvent } from "react";

// the SAME sign-up sheet the landing shows (Continue with Google / X / Email, the email code typed in the sheet) — loaded only
// when a guest actually taps, so the feed's first load carries none of it
const GuestSignInPrompt = dynamic(() => import("@/features/downloads/guest-sign-in-prompt").then((m) => m.GuestSignInPrompt), { ssr: false });

/**
 * The guest's view of /feed (owner, 2026-12-01: "make the feed page open to an anonymous user but can't interact, any
 * interaction instantly shows the sign in modal" — then "the feed sign in modal should be the general landing sign in modal that
 * has Google and all, just like it is").
 *
 * A visitor who is not signed in watches and scrolls; any tap, key or focus inside is caught before it reaches a control and
 * opens the landing's sign-up sheet (features/downloads/guest-sign-in-prompt.tsx) with the feed's own words. Google, X and the
 * email code all bring them back to /feed. The capture rule is the Friends page's (features/social/guest-chat.tsx GuestLock).
 *
 * A client component of its own because the sheet's icon is a React node and the page that renders this is a server component.
 */
export function GuestFeedLock({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState(false);
  const stop = (e: SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  // an ad's "Tap for sound" goes through (owner, 2026-12-02: the feed ad plays with sound for guests too) — nothing else does
  const allowed = (e: SyntheticEvent) => e.target instanceof Element && !!e.target.closest("[data-guest-ok]");
  return (
    <>
      <div
        onClickCapture={(e) => {
          if (allowed(e)) return;
          stop(e);
          setAsk(true);
        }}
        onPointerDownCapture={(e) => {
          if (!allowed(e)) stop(e);
        }}
        onKeyDownCapture={(e) => {
          if (e.key === "Tab") return;
          stop(e);
          if (e.key === "Enter" || e.key === " ") setAsk(true);
        }}
        onFocusCapture={(e) => {
          if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) e.target.blur();
        }}
      >
        {children}
      </div>
      {ask ? (
        <GuestSignInPrompt
          onClose={() => setAsk(false)}
          next="/feed"
          title="Sign up to join in"
          body="Like, comment, share and save with a free Frenz account."
          icon={<Heart className="h-6 w-6" />}
        />
      ) : null}
    </>
  );
}
