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
  return open ? (
    <GuestSignInPrompt
      onClose={() => setOpen(false)}
      zClass="z-[160]"
      title="You've used today's free download"
      body="Sign up free to keep downloading — it takes a few seconds. Your downloads stay with you on every device, and you can download again right away."
    />
  ) : null;
}
