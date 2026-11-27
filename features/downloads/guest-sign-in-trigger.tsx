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

  return open ? <GuestSignInPrompt onClose={() => setOpen(false)} /> : null;
}
