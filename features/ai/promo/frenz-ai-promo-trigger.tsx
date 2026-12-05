"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { AI_PROMO, aiPromoDue, isAiPromoPage, withShow } from "@/lib/ai/promo";

/**
 * Opens the Frenz AI popup on the landing and the Download page (owner, 2026-12-05 — lib/ai/promo.ts).
 *
 * 🔴 The landing's LCP/FCP must not move (hard law): this is one timer, mounted with the app shell's deferred
 * islands two frames after first paint, and the popup is a dynamic import fetched only at the moment it shows —
 * a visitor it does not show to downloads none of it.
 */
const FrenzAiPromo = dynamic(() => import("@/features/ai/promo/frenz-ai-promo").then((m) => m.FrenzAiPromo), { ssr: false });

/** True only for the page the visitor opened; a later in-app visit counts its 5 s from that navigation. */
let firstPage = true;

/*
  The visitor is typing or pasting (the paste box): never take the keyboard away mid-word. A key or paste in the last
  3 s — NOT "a field has focus": the paste box focuses itself on a wide screen, and that check kept the popup from
  ever opening there (measured 2026-12-05).
*/
let lastKeyAt = 0;
const TYPING_QUIET_MS = 3_000;
function typing(): boolean {
  return Date.now() - lastKeyAt < TYPING_QUIET_MS;
}

export function FrenzAiPromoTrigger() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!pathname || !isAiPromoPage(pathname)) return;
    // "5 seconds after landing": from the page's own start on the first load, from the navigation after that
    const delay = firstPage ? Math.max(0, AI_PROMO.delayMs - performance.now()) : AI_PROMO.delayMs;
    firstPage = false;
    const onKey = () => {
      lastKeyAt = Date.now();
    };
    window.addEventListener("keydown", onKey, { capture: true, passive: true });
    window.addEventListener("paste", onKey, { capture: true, passive: true });
    let timer = 0;
    let waited = 0;
    const attempt = () => {
      if (document.visibilityState !== "visible" || typing()) {
        // try again shortly; give up on this visit after a minute rather than appear long after landing
        waited += 2_000;
        if (waited <= 60_000) timer = window.setTimeout(attempt, 2_000);
        return;
      }
      // another dialog (the sign-in sheet, a full-screen ad) has the screen: not this visit, and it does not count
      if (document.querySelector('[aria-modal="true"]')) return;
      try {
        if (sessionStorage.getItem(AI_PROMO.sessionKey)) return;
        const raw = localStorage.getItem(AI_PROMO.storageKey);
        const now = Date.now();
        if (!aiPromoDue(raw, now)) return;
        localStorage.setItem(AI_PROMO.storageKey, withShow(raw, now));
        sessionStorage.setItem(AI_PROMO.sessionKey, "1");
      } catch {
        // storage blocked (a sandboxed embed, some private modes): without the count it could show on every visit — so not at all
        return;
      }
      setOpen(true);
    };
    timer = window.setTimeout(attempt, delay);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey, { capture: true });
      window.removeEventListener("paste", onKey, { capture: true });
    };
  }, [pathname]);

  return open ? <FrenzAiPromo onClose={() => setOpen(false)} /> : null;
}
