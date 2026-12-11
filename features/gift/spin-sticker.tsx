"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { useStickerTurn } from "./sticker-turn";

/** Wraps any sticker (gift art, a video sticker, a glyph) so it takes its turn in the page's 3D spin (sticker-turn.ts). */
export function SpinSticker({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useStickerTurn<HTMLSpanElement>();
  return (
    <span ref={ref} className={cn("fz-sticker3d inline-block", className)}>
      {children}
    </span>
  );
}
