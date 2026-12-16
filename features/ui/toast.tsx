"use client";

import { AlertCircle, CheckCircle2, Info, Loader2, X } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";

import { cn } from "@/lib/utils";

export type ToastType = "info" | "success" | "error" | "loading";
export interface ToastAction {
  label: string;
  onClick: () => void;
}
export interface Toast {
  id: string;
  message: string;
  type: ToastType;
  action?: ToastAction;
  /** the X was tapped (not the action, not a timeout) */
  onDismiss?: () => void;
}

let toasts: Toast[] = [];
const listeners = new Set<() => void>();
const emit = () => {
  toasts = [...toasts];
  for (const l of listeners) l();
};

/** Show a toast. Returns its id so a "loading" toast can be resolved later. */
export function toast(
  message: string,
  type: ToastType = "info",
  opts?: { id?: string; duration?: number; action?: ToastAction; onDismiss?: () => void },
): string {
  const id = opts?.id ?? crypto.randomUUID();
  const existing = toasts.findIndex((t) => t.id === id);
  const next: Toast = { id, message, type, action: opts?.action, onDismiss: opts?.onDismiss };
  if (existing >= 0) toasts[existing] = next;
  else toasts = [...toasts, next];
  emit();
  const duration = opts?.duration ?? (type === "loading" ? 0 : 3800);
  if (duration > 0) setTimeout(() => dismissToast(id), duration);
  return id;
}
export function dismissToast(id: string) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

const ICON = { info: Info, success: CheckCircle2, error: AlertCircle, loading: Loader2 } as const;
const TINT = {
  info: "text-blue-500",
  success: "text-emerald-500",
  error: "text-rose-500",
  loading: "text-primary",
} as const;

/*
  Which pages have a host. The app shell mounts one; some pages (the marketing group: /history) have none, so a toast
  raised there was never seen (owner 2026-12-15: "When I click on a media to private, nothing happens"). A feature that
  can run on such a page mounts <Toaster fallback />: it draws only while no regular host is mounted, never twice.
*/
let hosts = 0;
const hostListeners = new Set<() => void>();
const subscribeHosts = (l: () => void) => {
  hostListeners.add(l);
  return () => void hostListeners.delete(l);
};

/**
 * Mounted once in the app shell. `fallback`: only while no other host is mounted (a page without the shell).
 * `overlay`: always draws and never counts as a host — for inside a top-layer <dialog> (the player), where the
 * shell host is hidden behind the dialog.
 */
export function Toaster({ fallback = false, overlay = false }: { fallback?: boolean; overlay?: boolean } = {}) {
  useEffect(() => {
    if (fallback || overlay) return;
    hosts++;
    for (const l of hostListeners) l();
    return () => {
      hosts--;
      for (const l of hostListeners) l();
    };
  }, [fallback, overlay]);
  const hasHost = useSyncExternalStore(subscribeHosts, () => hosts > 0, () => true);
  const items = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => toasts,
    () => toasts,
  );

  if (fallback && !overlay && hasHost) return null;
  return (
    <div className="pointer-events-none fixed bottom-20 right-4 z-[100] flex w-[min(92vw,22rem)] flex-col gap-2 lg:bottom-4">
      {/*
        ── Entry animation in CSS, not framer-motion ─────────────────────────
        This component is mounted on the LANDING page, and its `motion.div`
        was the last thing pulling framer-motion — 39 kB gzipped — into the
        cold-entry bundle, for one fade-and-rise on a toast nobody has seen
        yet when the page loads.

        The entry is a keyframe (`animate-in` / `slide-in-from-bottom`), which
        is what the rest of this codebase already uses for exactly this. The
        EXIT animation is dropped deliberately rather than reimplemented: it
        needs a component to stay mounted after removal, which is the one thing
        `AnimatePresence` is genuinely for, and a toast disappearing instantly
        is a fair trade for 13% of the landing page's budget.
      */}
      {items.map((t) => {
          const Icon = ICON[t.type];
          return (
            <div
              key={t.id}
              className="pointer-events-auto flex items-center gap-3 rounded-xl border border-border/70 bg-card p-3.5 text-sm shadow-elevated animate-in fade-in slide-in-from-bottom-4 duration-200 motion-reduce:animate-none"
            >
              <Icon className={cn("h-5 w-5 shrink-0", TINT[t.type], t.type === "loading" && "animate-spin")} />
              <span className="min-w-0 flex-1 font-medium text-foreground">{t.message}</span>
              {t.action ? (
                <button
                  type="button"
                  onClick={() => {
                    dismissToast(t.id);
                    t.action!.onClick();
                  }}
                  className="shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-primary transition hover:bg-secondary"
                >
                  {t.action.label}
                </button>
              ) : null}
              <button type="button" onClick={() => { dismissToast(t.id); t.onDismiss?.(); }} aria-label="Dismiss" className="shrink-0 text-muted-foreground transition hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
    </div>
  );
}
