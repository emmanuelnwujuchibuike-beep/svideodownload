"use client";

import { motion } from "framer-motion";
import { Download, LogIn, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo } from "react";

import { Portal } from "@/components/ui/portal";

/**
 * The sign-up prompt a guest sees on their SECOND download (owner, 2026-11-27): "sign up so you don't lose your
 * download across devices, and use other features with faster repeated downloads." The download does not start —
 * they sign up or log in to continue (lib/downloads/guest-gate.ts).
 *
 * "Opens the sign in page instantly": /login is prefetched the moment this shows (a real tap already happened, so
 * this is not load-time prefetching), and both buttons are plain links. `next` brings them back to the page they
 * were on, where the download is one tap away again — signed in this time.
 */
export function GuestSignInPrompt({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const href = useMemo(() => {
    const here = typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`;
    return `/login?next=${encodeURIComponent(here)}`;
  }, []);

  useEffect(() => {
    router.prefetch("/login");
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
  }, [router, onClose]);

  /* Portalled: a `fixed` overlay is clipped by any blurred/transformed ancestor (components/ui/portal.tsx). */
  return (
    <Portal>
      <motion.div className="fixed inset-0 z-[95] flex items-end justify-center p-3 sm:items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-background/70" />
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-sign-in-title"
          initial={{ y: 24, opacity: 0, scale: 0.98 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          transition={{ type: "spring", stiffness: 360, damping: 30 }}
          className="relative w-full max-w-md overflow-hidden rounded-3xl border border-border/70 bg-card p-6 shadow-elevated"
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
            <Download className="h-6 w-6" />
          </span>

          <h2 id="guest-sign-in-title" className="mt-4 text-xl font-bold tracking-[-0.02em]">
            Sign up to keep downloading
          </h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Sign up so you don&apos;t lose your downloads across devices, and use other features with faster repeated downloads.
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            <Link
              href={href}
              prefetch
              onClick={onClose}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 via-violet-600 to-purple-600 px-5 py-3.5 text-sm font-semibold text-white shadow-lg shadow-violet-500/25 transition hover:opacity-95 active:scale-[0.98]"
            >
              <UserPlus className="h-4 w-4" /> Sign up
            </Link>
            <Link
              href={href}
              prefetch
              onClick={onClose}
              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-border/70 px-5 py-3 text-sm font-semibold text-foreground transition hover:bg-secondary active:scale-[0.98]"
            >
              <LogIn className="h-4 w-4" /> Log in
            </Link>
          </div>
        </motion.div>
      </motion.div>
    </Portal>
  );
}
