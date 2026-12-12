"use client";

import { useCallback, useRef } from "react";

/**
 * Stickers turn in 3D, a slow 360° each, ONE AT A TIME, the first on the screen first (owner, 2026-12-10: "make stickers
 * 3D, that animate 360 slowly one at a time, first sticker should animate before the others — in the sticker gallery, when
 * sent in comment, chat and everywhere sticker is").
 *
 * One scheduler for the whole page: every mounted sticker registers; the turn goes to the next one IN DOCUMENT ORDER that
 * is on screen, its spin plays once (CSS `.fz-sticker-spin`, transform only — the compositor), then a short pause and the
 * next. Only ever one sticker moving (the old loop played every sticker at once, forever). Nothing runs while the tab is
 * hidden, with no sticker on screen, or under reduced motion.
 */
const SPIN_CLASS = "fz-sticker-spin";
/** Fired on a sticker just before its turn starts: a 3D-rendered sticker fetches its frame strip then (spin-sticker.tsx). */
export const STICKER_TURN_EVENT = "fz-sticker-turn";
const SPIN_MS = 3200; // must match the animation in globals.css
const GAP_MS = 700;

const all = new Set<HTMLElement>();
const onScreen = new Set<HTMLElement>();
let observer: IntersectionObserver | null = null;
let current: HTMLElement | null = null;
let timer: number | null = null;
let idle = true;

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function inOrder(list: HTMLElement[]): HTMLElement[] {
  return list.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}

function schedule(ms: number): void {
  if (timer !== null) window.clearTimeout(timer);
  timer = window.setTimeout(step, ms);
}

function step(): void {
  timer = null;
  if (current) current.classList.remove(SPIN_CLASS);
  if (document.hidden || reduced()) {
    idle = true;
    return;
  }
  const visible = inOrder([...onScreen].filter((el) => el.isConnected));
  if (!visible.length) {
    current = null;
    idle = true;
    return;
  }
  // the next one after the last to turn, in page order; from the top again after the last
  const after = current && current.isConnected ? visible.find((el) => current!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) : visible[0];
  const next = after ?? visible[0]!;
  current = next;
  idle = false;
  next.dispatchEvent(new Event(STICKER_TURN_EVENT));
  void next.offsetWidth; // restart the animation even when the same sticker turns again
  next.classList.add(SPIN_CLASS);
  schedule(SPIN_MS + GAP_MS);
}

function wake(delay = 350): void {
  if (idle && timer === null) {
    idle = false;
    schedule(delay);
  }
}

function ensureObserver(): IntersectionObserver | null {
  if (observer || typeof IntersectionObserver === "undefined") return observer;
  observer = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const el = e.target as HTMLElement;
      if (e.isIntersecting) onScreen.add(el);
      else {
        onScreen.delete(el);
        el.classList.remove(SPIN_CLASS);
      }
    }
    wake();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) wake();
  });
  return observer;
}

function register(el: HTMLElement): void {
  all.add(el);
  ensureObserver()?.observe(el);
}

function unregister(el: HTMLElement): void {
  all.delete(el);
  onScreen.delete(el);
  observer?.unobserve(el);
  el.classList.remove(SPIN_CLASS);
  if (current === el) current = null;
}

/** A ref callback for a sticker element: it joins the page's one-at-a-time 3D turn. */
export function useStickerTurn<T extends HTMLElement>(): (el: T | null) => void {
  const last = useRef<T | null>(null);
  return useCallback((el: T | null) => {
    if (last.current && last.current !== el) unregister(last.current);
    last.current = el;
    if (el) register(el);
  }, []);
}

/** Test hook. */
export const __stickerTurn = { all, onScreen, SPIN_MS, GAP_MS };
