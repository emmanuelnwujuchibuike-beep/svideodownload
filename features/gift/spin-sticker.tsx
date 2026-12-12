"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { stickerTurnSprite } from "@/lib/gift/sticker-url";
import { cn } from "@/lib/utils";

import { STICKER_TURN_EVENT, useStickerTurn } from "./sticker-turn";

/**
 * Wraps any sticker (gift art, a video sticker, a glyph) so it takes its turn in the page's one-at-a-time spin
 * (sticker-turn.ts).
 *
 * A Blender-rendered sticker (owner 2026-12-11: "use blender to render 3D stickers that only animate one at a time") has a
 * turntable strip next to its still (`/stickers/3d/<slug>-turn.webp`, 48 frames side by side). On ITS turn — and only
 * then — the strip is fetched once and played through with CSS `steps()` on a transform (the compositor); the still is
 * frame 1, so the turn starts and ends on exactly the picture that was showing. Anything without a strip (an admin
 * upload, a glyph) keeps the CSS 3D card turn.
 */
export function SpinSticker({ children, className }: { children: ReactNode; className?: string }) {
  const turnRef = useStickerTurn<HTMLSpanElement>();
  const el = useRef<HTMLSpanElement | null>(null);
  const [sprite, setSprite] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const ref = useCallback(
    (node: HTMLSpanElement | null) => {
      el.current = node;
      turnRef(node);
    },
    [turnRef],
  );

  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const onTurn = () => {
      if (sprite) return;
      const still = node.querySelector<HTMLImageElement>("img:not(.fz-turn-strip)");
      const s = stickerTurnSprite(still?.getAttribute("src"));
      if (s) setSprite(s);
    };
    node.addEventListener(STICKER_TURN_EVENT, onTurn);
    return () => node.removeEventListener(STICKER_TURN_EVENT, onTurn);
  }, [sprite]);

  return (
    <span ref={ref} data-turn={ready ? "ready" : undefined} className={cn("fz-sticker3d relative inline-block", className)}>
      {children}
      {sprite ? (
        <span className="fz-turn" aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element -- a frame strip played with CSS steps(), not a picture */}
          <img src={sprite} alt="" className="fz-turn-strip" decoding="async" onLoad={() => setReady(true)} onError={() => setSprite(null)} />
        </span>
      ) : null}
    </span>
  );
}
