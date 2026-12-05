"use client";

import { ArrowRight, Download, X } from "lucide-react";
import { useEffect, useMemo } from "react";

import { Portal } from "@/components/ui/portal";
import { continueOnMainHref } from "@/lib/download-site/site";

/**
 * "Sign in to keep downloading" on download.frenzsave.com (owner chose "Continue on frenzsave.com", 2026-12-05).
 *
 * The app's own prompt (features/downloads/guest-sign-in-prompt.tsx) signs in IN PLACE — but the account and its sign-in
 * callbacks live on frenzsave.com, and the session cookie stays there. So here the one button opens frenzsave.com's
 * sign-in, which brings the visitor back to /downloads with the link they were saving filled in and fetched
 * (features/downloads/download-box.tsx `?u=`). Same words as the app's prompt, no animation library, portalled (a
 * `fixed` overlay under a blurred header is clipped otherwise).
 */
export function ContinueOnMainSheet({ onClose }: { onClose: () => void }) {
  // the link in the paste box — the one this download was for
  const href = useMemo(() => {
    const field = typeof document === "undefined" ? null : (document.querySelector('#download input[type="url"], input[type="url"]') as HTMLInputElement | null);
    return continueOnMainHref(field?.value);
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

  return (
    <Portal>
      <div className="fixed inset-0 z-[160] flex items-end justify-center p-3 sm:items-center">
        <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-background/70" />
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="continue-title"
          className="frenz-ui relative w-full max-w-md rounded-3xl border border-border/70 bg-card p-6 shadow-elevated"
          style={{ marginBottom: "env(safe-area-inset-bottom)" }}
        >
          <button type="button" onClick={onClose} aria-label="Close" className="absolute right-4 top-4 rounded-lg p-1.5 text-muted-foreground transition hover:bg-secondary hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow-lg shadow-violet-500/25">
            <Download className="h-6 w-6" aria-hidden />
          </span>
          <h2 id="continue-title" className="mt-4 text-xl font-bold tracking-[-0.02em]">
            Sign in to keep downloading
          </h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            It&apos;s free and takes a few seconds. Sign in on Frenzsave and your download carries on right away, with your downloads on any device.
          </p>
          <a href={href} className="mt-6 flex min-h-[3rem] w-full items-center justify-center gap-2 rounded-full bg-foreground px-5 text-[15px] font-semibold text-background">
            Sign in to continue <ArrowRight className="h-4 w-4" aria-hidden />
          </a>
          <button type="button" onClick={onClose} className="mt-2 flex min-h-[2.75rem] w-full items-center justify-center rounded-full text-sm font-medium text-muted-foreground hover:text-foreground">
            Not now
          </button>
        </div>
      </div>
    </Portal>
  );
}
