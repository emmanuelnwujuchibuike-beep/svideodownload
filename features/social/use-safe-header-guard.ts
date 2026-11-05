"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * The chat header never sits under the clock (owner, 2026-11-05: "the chat safe area issue wasn't fixed" — after two
 * fixes aimed at a leftover scroll offset). Whatever the cause on a given iPhone, the header's CONTENT is measured where
 * it actually landed; in the installed iOS app, if it is above the status bar's bottom, the header grows by exactly the
 * missing amount. Event-driven only (mount, resize, the visual viewport, a return to the app) — nothing runs while still.
 *
 * It also records what it saw, for a device that has opened the admin dashboard (the `frenz-admin-diag` flag,
 * features/admin/admin-shell.tsx): the inset, the classes the safe-area floor needs, the scroll and viewport offsets,
 * so the CAUSE can be fixed from one screenshot. Members never see it.
 */
export const ADMIN_DIAG_KEY = "frenz-admin-diag";
/** the bottom of the status bar we keep the header's content below (44 px floor + a hair) */
const MIN_CONTENT_TOP = 46;

export interface SafeHeaderDiag {
  contentTop: number;
  added: number;
  safeTopVar: string;
  envInset: string;
  htmlClass: string;
  scrollY: number;
  vvOffsetTop: number;
  vvHeight: number;
  innerHeight: number;
  standalone: boolean;
}

function installedIos(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  let standalone = nav.standalone === true;
  try {
    standalone ||= window.matchMedia("(display-mode: standalone)").matches;
  } catch {
    /* ignore */
  }
  const p = navigator.platform || "";
  const ios = /iPad|iPhone|iPod/.test(p) || (navigator.maxTouchPoints > 1 && /Mac/.test(p));
  return standalone && ios;
}

function envInsetTop(): string {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:0;left:0;height:env(safe-area-inset-top);width:0;visibility:hidden;pointer-events:none";
  document.body.appendChild(probe);
  const h = probe.getBoundingClientRect().height;
  probe.remove();
  return `${Math.round(h)}px`;
}

export function useSafeHeaderGuard(ref: RefObject<HTMLElement | null>): SafeHeaderDiag | null {
  const [diag, setDiag] = useState<SafeHeaderDiag | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !installedIos()) return;
    let added = 0;
    let admin = false;
    try {
      admin = localStorage.getItem(ADMIN_DIAG_KEY) === "1";
    } catch {
      /* ignore */
    }
    const check = () => {
      if (!el.isConnected || window.innerWidth >= 1024) return;
      const pt = parseFloat(getComputedStyle(el).paddingTop) || 0;
      const top = el.getBoundingClientRect().top;
      // where the content would sit WITHOUT our correction
      const contentTop = top + pt - added;
      const need = Math.max(0, Math.ceil(MIN_CONTENT_TOP - contentTop));
      if (need !== added) {
        added = need;
        // the class padding plus exactly what is missing
        el.style.paddingTop = need > 0 ? `calc(0.5rem + var(--frenz-safe-top) + ${need}px)` : "";
      }
      if (admin && need > 0) {
        const vv = window.visualViewport;
        setDiag({
          contentTop: Math.round(contentTop),
          added: need,
          safeTopVar: getComputedStyle(document.documentElement).getPropertyValue("--frenz-safe-top").trim() || "(unset)",
          envInset: envInsetTop(),
          htmlClass: document.documentElement.className,
          scrollY: Math.round(window.scrollY),
          vvOffsetTop: Math.round(vv?.offsetTop ?? 0),
          vvHeight: Math.round(vv?.height ?? 0),
          innerHeight: window.innerHeight,
          standalone: true,
        });
      }
    };
    const soon = () => requestAnimationFrame(check);
    check();
    const timers = [setTimeout(check, 300), setTimeout(check, 1200)];
    const vv = window.visualViewport;
    window.addEventListener("resize", soon);
    vv?.addEventListener("resize", soon);
    vv?.addEventListener("scroll", soon);
    document.addEventListener("visibilitychange", soon);
    window.addEventListener("pageshow", soon);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener("resize", soon);
      vv?.removeEventListener("resize", soon);
      vv?.removeEventListener("scroll", soon);
      document.removeEventListener("visibilitychange", soon);
      window.removeEventListener("pageshow", soon);
      el.style.paddingTop = "";
    };
  }, [ref]);

  return diag;
}
