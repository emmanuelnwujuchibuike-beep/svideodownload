"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { GUEST_SIGN_IN_EVENT } from "@/lib/downloads/guest-gate";

/**
 * Opens the sign-up prompt when the download manager refuses a guest's second download (lib/downloads/guest-gate.ts,
 * owner 2026-11-27). Mounted once in the app shell, like the storage-full gate: one listener until it fires, and the
 * prompt itself is a dynamic import, so a visitor who never reaches it downloads none of it.
 */
const GuestSignInPrompt = dynamic(() => import("@/features/downloads/guest-sign-in-prompt").then((m) => m.GuestSignInPrompt), {
  ssr: false,
});

/** On download.frenzsave.com the account lives elsewhere: sign in continues on frenzsave.com (lib/download-site/site.ts). */
const ContinueOnMainSheet = dynamic(() => import("@/features/download-site/continue-sheet").then((m) => m.ContinueOnMainSheet), { ssr: false });

export function GuestSignInTrigger() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onAsk = () => setOpen(true);
    window.addEventListener(GUEST_SIGN_IN_EVENT, onAsk);
    return () => window.removeEventListener(GUEST_SIGN_IN_EVENT, onAsk);
  }, []);

  /*
    Owner 2026-12-04 ("someone may be lost or don't know what to do"): the prompt opens ABOVE everything — the full-screen
    download ad plays while a download prepares (z-[135]), and a refusal mid-ad used to open this underneath it — and it
    says plainly why the download did not start.
  */
  if (open && /^download\./i.test(window.location.hostname)) return <ContinueOnMainSheet onClose={() => setOpen(false)} />;
  return open ? (
    <GuestSignInPrompt
      onClose={() => setOpen(false)}
      zClass="z-[160]"
      // owner 2026-12-04: "you put you have used your today limit, instead of sign in to continue downloading, watching from
      // any device and also explore other features — anonymous limit is not a daily limit": never "today", never "come back"
      title="Sign in to keep downloading"
      body="It's free and takes a few seconds. Keep downloading right away, watch your downloads on any device, and explore everything else on Frenz."
    />
  ) : null;
}
