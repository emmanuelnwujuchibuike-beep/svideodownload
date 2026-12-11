"use client";

import { useEffect } from "react";

import { heroVideoStore } from "./hero-video-store";

/** Movement before a gesture is read as a swipe (horizontal) or a scroll (vertical). */
const LOCK_PX = 8;

/**
 * Slide the hero videos by hand (owner, 2026-12-04: "users should be able to manually slide it"). Attached to a surface
 * over the video — the hero's words area on the landing / Download page (hero-swipe.tsx, by id), or the Frenz AI video
 * itself (the engine attaches it). A horizontal drag moves the videos with the finger (hero-video-engine.ts writes the
 * transforms, once a frame); a vertical one is left to the page, so scrolling never fights the slideshow
 * (`touch-action: pan-y` on the surface). A press on a button, link or field is never a swipe. Passive listeners only —
 * nothing here can delay a scroll. Returns the detach.
 */
export function attachSwipe(el: HTMLElement): () => void {
  let id = -1;
  let x0 = 0;
  let y0 = 0;
  let t0 = 0;
  let mode: "" | "x" | "y" = "";
  let lastX = 0;
  let lastT = 0;
  let vx = 0;

  const down = (e: PointerEvent) => {
    if (id !== -1 || (e.pointerType === "mouse" && e.button !== 0)) return;
    if ((e.target as Element | null)?.closest("button, a, input, textarea, select, [role=button]")) return;
    const s = heroVideoStore.get();
    // a tap pauses / plays any hero video; sliding needs two
    if (!s.available) return;
    id = e.pointerId;
    x0 = lastX = e.clientX;
    y0 = e.clientY;
    t0 = lastT = e.timeStamp;
    mode = "";
    vx = 0;
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - x0;
    const dy = e.clientY - y0;
    if (!mode) {
      if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return;
      mode = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (mode === "x") el.setPointerCapture?.(e.pointerId);
    }
    if (mode !== "x" || heroVideoStore.get().count < 2) return;
    const dt = e.timeStamp - lastT;
    if (dt > 0) vx = 0.8 * ((e.clientX - lastX) / dt) + 0.2 * vx;
    lastX = e.clientX;
    lastT = e.timeStamp;
    heroVideoStore.drag(dx);
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    if (mode === "x" && heroVideoStore.get().count >= 2) heroVideoStore.release(e.clientX - x0, e.timeStamp - t0 > 0 ? vx : 0);
    // 🔴 a TAP (no slide, no scroll, under half a second) pauses the hero or plays it again (owner, 2026-12-10)
    else if (!mode && e.timeStamp - t0 < 500) heroVideoStore.togglePause();
    id = -1;
    mode = "";
  };
  const cancel = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    if (mode === "x") heroVideoStore.release(0, 0);
    id = -1;
    mode = "";
  };

  el.addEventListener("pointerdown", down, { passive: true });
  el.addEventListener("pointermove", move, { passive: true });
  el.addEventListener("pointerup", up, { passive: true });
  el.addEventListener("pointercancel", cancel, { passive: true });
  return () => {
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
    el.removeEventListener("pointercancel", cancel);
  };
}

/** The same, attached to an element found by id (the landing / Download hero's words area). */
export function useHeroSwipe(targetId: string) {
  useEffect(() => {
    const el = document.getElementById(targetId);
    return el ? attachSwipe(el) : undefined;
  }, [targetId]);
}
