"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

/**
 * A plain white bottom sheet (Create Post brief 2026-11-06 §2.2; design/create-post.html `.sheet`): a scrim, a sheet with
 * a 30 px top radius, a grab handle and at most 88% of the screen. It closes on a scrim tap, a swipe down from the handle,
 * or Esc, and keeps focus inside while open (returned to whatever had it on close).
 *
 * No blur anywhere: the scrim is a flat tint (overheating rule: no live blur on a full-screen scrim). Motion follows the
 * app's easing and is off under prefers-reduced-motion.
 */
export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  z = 150,
  label,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  /** pinned under the scrolling content: the sheet's main action */
  footer?: ReactNode;
  z?: number;
  label?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [dy, setDy] = useState(0);
  const drag = useRef<{ y: number; active: boolean }>({ y: 0, active: false });
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const el = panel.current;
    const focusables = () => (el ? [...el.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute("disabled")) : []);
    requestAnimationFrame(() => (focusables()[0] ?? el)?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const list = focusables();
      if (!list.length) return;
      const first = list[0]!;
      const last = list[list.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      before?.focus?.();
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) setDy(0);
  }, [open]);

  if (!mounted) return null;
  return createPortal(
    <div aria-hidden={!open} className={cn("fixed inset-0", open ? "pointer-events-auto" : "pointer-events-none")} style={{ zIndex: z }}>
      <div
        className={cn("absolute inset-0 bg-[rgba(14,14,18,.38)] transition-opacity duration-200 motion-reduce:transition-none", open ? "opacity-100" : "opacity-0")}
        onClick={onClose}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label ?? (typeof title === "string" ? title : undefined)}
        tabIndex={-1}
        className={cn(
          "absolute inset-x-0 bottom-0 mx-auto flex max-h-[88vh] w-full max-w-[440px] flex-col rounded-t-[30px] bg-white pt-2 text-[#0E0E12] shadow-[0_-20px_50px_-20px_rgba(14,14,18,.3)] outline-none dark:bg-neutral-900 dark:text-white",
          "transition-transform duration-[380ms] [transition-timing-function:cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none",
        )}
        style={{ transform: open ? `translateY(${dy}px)` : "translateY(105%)", transition: drag.current.active ? "none" : undefined }}
      >
        <div
          className="flex shrink-0 touch-none justify-center pb-2.5 pt-1"
          onPointerDown={(e) => {
            drag.current = { y: e.clientY, active: true };
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (drag.current.active) setDy(Math.max(0, e.clientY - drag.current.y));
          }}
          onPointerUp={() => {
            drag.current.active = false;
            if (dy > 110) onClose();
            else setDy(0);
          }}
        >
          <span aria-hidden className="h-[5px] w-10 rounded-full bg-[#DDDBE6] dark:bg-white/20" />
        </div>
        {title ? <h3 className="px-5 pb-0.5 pt-1 text-[20px] font-extrabold tracking-[-0.02em]">{title}</h3> : null}
        {subtitle ? <p className="px-5 pb-3.5 text-[13px] font-medium text-[#8A8A96]">{subtitle}</p> : null}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        {footer ? <div className="shrink-0 px-5 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-3.5">{footer}</div> : <div className="pb-[calc(env(safe-area-inset-bottom)+16px)]" />}
      </div>
    </div>,
    document.body,
  );
}

/** The sheet's main button: the design's black pill. */
export function SheetCta({ children, onClick, disabled, quiet }: { children: ReactNode; onClick: () => void; disabled?: boolean; quiet?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "h-[52px] w-full rounded-full text-[15.5px] font-extrabold transition active:scale-[0.98] disabled:opacity-50",
        quiet ? "bg-[#F4F3F8] text-[#0E0E12] dark:bg-white/10 dark:text-white" : "bg-[#0E0E12] text-white shadow-[0_10px_24px_-10px_rgba(14,14,18,.45)] dark:bg-white dark:text-[#0E0E12]",
      )}
    >
      {children}
    </button>
  );
}
