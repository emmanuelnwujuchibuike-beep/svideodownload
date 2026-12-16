"use client";

import { CircleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/** What the "!" says (owner 2026-12-16). Free limits count per phone, so a second account starts where the first stopped. */
export const LIMIT_DEVICE_HELP = "Creating another account carries the same limit.";

/**
 * The small "!" beside "… limit reached on this device" (owner 2026-12-16): a tap shows one line, a second tap or a
 * tap elsewhere hides it. Inherits the text colour, so it sits on the white sheet and the dark player alike. Tiny, no
 * dependencies, nothing running until it is tapped.
 */
export function LimitDeviceHelp({ className, align = "center" }: { className?: string; align?: "center" | "start" }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);
  return (
    <span ref={box} className={cn("relative inline-flex align-middle", className)}>
      <button
        type="button"
        aria-label="Why on this device?"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className="inline-flex h-7 w-7 items-center justify-center rounded-full opacity-70 transition active:scale-90 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
      >
        <CircleAlert className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden />
      </button>
      {open ? (
        <span
          role="status"
          className={cn(
            "absolute top-full z-50 mt-1.5 w-max max-w-[15rem] whitespace-normal rounded-xl bg-neutral-900 px-3 py-2 text-left text-[12.5px] font-medium normal-case leading-snug tracking-normal text-white shadow-lg ring-1 ring-white/10",
            align === "center" ? "left-1/2 -translate-x-1/2" : "right-0",
          )}
        >
          {LIMIT_DEVICE_HELP}
        </span>
      ) : null}
    </span>
  );
}
