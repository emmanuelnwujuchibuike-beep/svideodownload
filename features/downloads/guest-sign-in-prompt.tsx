"use client";

import { motion } from "framer-motion";
import { Download, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Portal } from "@/components/ui/portal";
import { AuthPanel } from "@/features/auth/auth-panel";

/**
 * The sign-up prompt a guest sees on their SECOND download (owner, 2026-11-27): "sign up so you don't lose your
 * download across devices, and use other features with faster repeated downloads." The download does not start —
 * they sign up or log in to continue (lib/downloads/guest-gate.ts).
 *
 * Signs in RIGHT HERE (owner, 2026-11-28: "users sign in directly without going to another page"): the same
 * Continue with Google / X / Email buttons as /login (AuthPanel), and the email code is typed in this sheet too.
 * `next` is the page they were on, so Google / X / the code all bring them back to it, where the download is one tap
 * away again — signed in this time. X shows only once Supabase can start it (/api/auth/providers, the same answer
 * /login renders); that is asked when the prompt opens, a real tap, never on page load.
 *
 * The same sheet asks a referred advertiser to sign in before "Start a campaign" (owner, 2026-11-29 —
 * features/ads-platform/start-campaign-link.tsx), with its own words and `next`.
 */
export function GuestSignInPrompt({
  onClose,
  next,
  title = "Sign up to keep downloading",
  body = "Sign up so you don’t lose your downloads across devices, and use other features with faster repeated downloads.",
  icon,
  zClass = "z-[95]",
}: {
  onClose: () => void;
  /** where Google / X / the email code bring them back to — by default the page they are on */
  next?: string;
  title?: string;
  body?: string;
  icon?: React.ReactNode;
  /** the stacking class — a full-screen ad (z-[135]) needs the sheet above it (owner, 2026-12-01: the ad's Pro button) */
  zClass?: string;
}) {
  const here = useMemo(() => next ?? (typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`), [next]);
  const [showX, setShowX] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/auth/providers", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { x?: boolean } | null) => setShowX(b?.x === true))
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const previous = document.body.style.overflowY;
    document.body.style.overflowY = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflowY = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  /* Portalled: a `fixed` overlay is clipped by any blurred/transformed ancestor (components/ui/portal.tsx). */
  return (
    <Portal>
      <motion.div className={`fixed inset-0 ${zClass} flex items-end justify-center p-3 sm:items-center`} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-background/70" />
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-sign-in-title"
          initial={{ y: 24, opacity: 0, scale: 0.98 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          transition={{ type: "spring", stiffness: 360, damping: 30 }}
          className="frenz-ui relative max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl border border-border/70 bg-card p-6 shadow-elevated"
          style={{ marginBottom: "env(safe-area-inset-bottom)" }}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="absolute right-4 top-4 rounded-lg p-1.5 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>

          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow-lg shadow-violet-500/25">
            {icon ?? <Download className="h-6 w-6" />}
          </span>

          <h2 id="guest-sign-in-title" className="mt-4 text-xl font-bold tracking-[-0.02em]">
            {title}
          </h2>
          <p className="mt-1.5 text-sm text-muted-foreground">{body}</p>

          <div className="mt-6">
            <AuthPanel next={here} showX={showX} />
          </div>
        </motion.div>
      </motion.div>
    </Portal>
  );
}
