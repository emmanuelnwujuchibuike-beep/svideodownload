"use client";

import { useEffect, useState } from "react";

/**
 * The height the keyboard is measured against: the LAYOUT viewport.
 *
 * 🔴 2026-10-15 (owner, iPhone screenshot in Safari: a big white band between
 * the chat composer and the keyboard, the thread header gone off the top).
 * Both hooks below used `window.innerHeight − visualViewport.height` as the
 * keyboard height. Newer iOS Safari shrinks `innerHeight` together with the
 * keyboard, so that difference reads ~0, the pin never engaged, and the fixed
 * thread rode up as if nothing were done — header off-screen, blank page
 * below the composer. `documentElement.clientHeight` is the layout viewport
 * (the initial containing block a `position: fixed` surface is sized
 * against), which the keyboard never shrinks; the larger of the two is used,
 * so a browser that does keep `innerHeight` full still measures the same.
 */
export function layoutViewportHeight(): number {
  return Math.max(window.innerHeight, document.documentElement.clientHeight || 0);
}

/**
 * Is a keyboard really up? Judged against the SCREEN, not the page.
 *
 * 🔴 2026-11-02 (owner: the chat header still goes under the clock after leaving the app and coming back — Feed and
 * Friends no longer do). On resume iOS hands the page stale sizes: `innerHeight` and the layout viewport can still be
 * the keyboard-era ones, so "visual viewport much smaller than the layout viewport" cannot tell a real keyboard from a
 * stale page. The screen never goes stale. A keyboard takes ~40% of a phone screen; Safari's own bars take ~15%; so a
 * visible height under 72% of the screen's height in this orientation is a keyboard, anything above is not.
 */
export function keyboardLikelyUp(visibleHeight: number, screenWidth: number, screenHeight: number, portrait: boolean): boolean {
  const long = Math.max(screenWidth, screenHeight);
  const short = Math.min(screenWidth, screenHeight);
  const full = portrait ? long : short;
  if (!full || !visibleHeight) return false;
  return visibleHeight < full * 0.72;
}

export interface VisualViewportState {
  height: number | null;
  /** Heuristic — there's no direct "keyboard is open" API, so this treats a
   * visual viewport materially smaller than the layout viewport as one. */
  keyboardOpen: boolean;
}

/**
 * Tracks `window.visualViewport` (iOS Safari 13+, all Chromium) so a
 * component can react to the on-screen keyboard opening/closing — e.g.
 * re-snapping a scrolled-to-bottom message list once the keyboard shrinks
 * its container height. Most layout-level keyboard issues (fixed bottom nav
 * hidden behind the keyboard) are handled at the CSS level by
 * `interactiveWidget: "resizes-content"` in app/layout.tsx instead — reach
 * for this hook only when a component needs to actually KNOW the keyboard
 * state in JS, not just reflow around it.
 */
export function useVisualViewport(): VisualViewportState {
  const [state, setState] = useState<VisualViewportState>({ height: null, keyboardOpen: false });

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      setState({
        height: vv.height,
        keyboardOpen: layoutViewportHeight() - vv.height > 120,
      });
    };
    update();
    vv.addEventListener("resize", update);
    return () => vv.removeEventListener("resize", update);
  }, []);

  return state;
}

/** Inline style that pins a `position: fixed; inset: 0` element to the VISUAL
 *  viewport. `null` means "don't override anything — plain CSS is correct". */
export interface ViewportPin {
  top: string;
  height: string;
  bottom: string;
}

/**
 * Glues a full-screen `fixed inset-0` surface to the part of the screen the
 * user can actually SEE — the visual viewport — instead of the layout viewport.
 *
 * Why (owner, 2026-07-16, reported twice: the chat's name/last-seen/call header
 * must stay fixed "even when the placeholder and keyboard is opened"):
 * `interactiveWidget: "resizes-content"` in app/layout.tsx handles this on
 * Chromium by shrinking the LAYOUT viewport, so `inset-0` reflows and the
 * header stays put. **Safari ignores `interactiveWidget`** — iOS keeps the
 * layout viewport at full height, shrinks the VISUAL viewport, and scrolls it
 * to reveal the focused input. A `position: fixed` element is anchored to the
 * unchanged layout viewport, so it rides up out of view. That's the reported
 * symptom, and it's documented platform behaviour, not a mistake in the
 * thread's own layout (its header is `shrink-0` above a `flex-1 overflow-y-auto`
 * list, which is correct).
 *
 * This tracks the visual viewport CONTINUOUSLY while mounted rather than a
 * one-shot "keyboard looks open" boolean check — a fixed 120px cutoff left
 * a SHORT keyboard (an iPad hardware-keyboard accessory bar, a floating/
 * split keyboard) never crossing it, pushed off-screen with no correction.
 *
 * 🔴 It DOES still gate on a smaller 80px `heightGap`, re-added 2026-08-16
 * (owner, urgent: the whole thread visibly dragged down and snapped back on
 * an ordinary touch). `offsetTop`/`resize` on the visual viewport don't only
 * fire for the keyboard — iOS Safari's own chrome (URL bar) collapse and
 * plain elastic overscroll move it too, with no height change to match, and
 * pinning to THAT dragged the fixed thread by the transient offset and
 * snapped it back the instant the transient resolved. 80px is comfortably
 * under any real keyboard's height (even a compact one) and reached within
 * the first few frames of a real keyboard's open animation, so this doesn't
 * reintroduce the old cutoff's jump in practice — it only refuses to pin on
 * a shift that was never the keyboard to begin with.
 *
 * It is a no-op in the common case: with no keyboard, `vv.height` equals the
 * layout height and `vv.offsetTop` is 0, so this resolves to exactly what
 * `inset-0` already does. `bottom` must be released to `auto` — `inset-0`'s
 * `bottom: 0` would otherwise fight the explicit height and stretch the box
 * back down under the keyboard.
 *
 * Returns `null` (no override) on large screens, where the thread is a normal
 * in-flow pane in the desktop split layout rather than a fixed overlay, and
 * where the CSS must stay authoritative.
 *
 * NOTE: this cannot be reproduced in a desktop browser — Chromium's headless
 * viewport never emulates the iOS keyboard's visual-viewport behaviour. It's
 * written against the documented platform contract and needs a real device to
 * confirm.
 */
export function useVisualViewportPin(): ViewportPin | null {
  const [pin, setPin] = useState<ViewportPin | null>(null);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    // Matches the `lg:` breakpoint the thread page uses to drop out of its
    // fixed-overlay mode.
    const desktop = window.matchMedia("(min-width: 1024px)");
    /*
      🔴 AN OFFSET LEFT BY A KEYBOARD ELSEWHERE (owner, 2026-10-28, second report: "the chat issue only appears on the
      admin account" — header under the clock, composer flush at the bottom, no keyboard). The admin is the one account
      that types into the admin unlock screen; iOS can leave the visual viewport offset after that keyboard, and the
      thread is entered with it already there. The scroll reset below only ran when THIS thread's field lost focus,
      so it never undid it. Now, with no field focused and no finger down, a viewport still offset after the scroll
      reset gets the thread pinned to what is actually visible; the pin lets go once the offset is back to 0.
      Never during a touch: that is the overscroll transient the 80px gate below exists for.
    */
    const stuck = { on: false };
    let touching = false;
    const isEditing = () => {
      const ae = document.activeElement;
      return ae instanceof HTMLElement && (ae.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName));
    };
    const pinToVisible = (): ViewportPin => ({ top: `${Math.round(vv.offsetTop)}px`, height: `${Math.round(vv.height)}px`, bottom: "auto" });
    const settle = () => {
      if (desktop.matches || touching || isEditing()) return;
      if (window.scrollY > 0) window.scrollTo(window.scrollX, 0);
      requestAnimationFrame(() => {
        if (touching || isEditing() || vv.offsetTop <= 1) return;
        stuck.on = true;
        const next = pinToVisible();
        setPin((prev) => (prev && prev.top === next.top && prev.height === next.height ? prev : next));
      });
    };
    const timers: ReturnType<typeof setTimeout>[] = [];
    const settleSoon = () => {
      timers.push(setTimeout(settle, 0), setTimeout(settle, 450));
    };

    /*
      🔴 BACK FROM THE BACKGROUND (owner, 2026-11-02: "this chat bug that affects the chat safe area when I leave the app
      and come back still happens"). Leaving the app from a thread usually means leaving with the composer focused. On
      return `settle` saw "editing" and did nothing, so the stale scroll offset iOS restores stayed — the fixed thread,
      header first, sat under the clock with the composer flush at the bottom. Now the return is judged against the
      screen (keyboardLikelyUp): with no keyboard really up, a still-focused field is stale — it is let go, any old pin
      is dropped and the thread goes back to the top. If iOS still holds the visual viewport offset after that, the pin
      follows what is visible (the "stuck" path). Repeated over the first 1.5 s: iOS settles its sizes late.
    */
    const keyboardUp = () => {
      let portrait = true;
      try {
        portrait = window.matchMedia("(orientation: portrait)").matches;
      } catch {
        /* assume portrait */
      }
      return keyboardLikelyUp(vv.height, window.screen?.width ?? 0, window.screen?.height ?? 0, portrait);
    };
    const resetAfterResume = () => {
      if (desktop.matches || touching || document.visibilityState !== "visible") return;
      if (keyboardUp()) {
        update();
        return;
      }
      const ae = document.activeElement;
      if (isEditing() && ae instanceof HTMLElement) ae.blur();
      stuck.on = false;
      setPin(null);
      if (window.scrollY !== 0 || vv.offsetTop > 1) window.scrollTo(window.scrollX, 0);
      requestAnimationFrame(() => {
        if (touching || isEditing() || vv.offsetTop <= 1) return;
        stuck.on = true;
        const next = pinToVisible();
        setPin((prev) => (prev && prev.top === next.top && prev.height === next.height ? prev : next));
      });
    };
    const onResume = () => {
      if (document.visibilityState !== "visible") return;
      for (const ms of [0, 150, 400, 900, 1500]) timers.push(setTimeout(resetAfterResume, ms));
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) onResume();
    };

    const update = () => {
      if (desktop.matches) {
        stuck.on = false;
        setPin(null);
        return;
      }
      /*
        🔴 ONLY PIN WHEN THE KEYBOARD IS ACTUALLY THE CAUSE (owner, 2026-08-16,
        urgent: "the chat... move the whole page when touched? it goes down
        and bring the whole page half down like is closing it but it will
        just bounce up back").

        `visualViewport`'s `scroll`/`resize` events don't ONLY fire for the
        keyboard — iOS Safari also moves `offsetTop` during its own chrome
        (URL bar) collapse/expand and during ordinary elastic overscroll, both
        of which a touch-drag on a `fixed inset-0` surface can trigger with no
        keyboard involved at all. Applying THAT `offsetTop` straight to the
        pin dragged the entire thread down by the transient amount, then
        snapped it back to 0 the moment the transient value resolved — the
        exact "moves, looks like it's closing, bounces back" symptom.

        A real keyboard is the one case that reliably shrinks `vv.height`
        well below the layout viewport for the whole time it's up; chrome
        collapse/overscroll leave height roughly where it was. Below this gap,
        resolve to `null` — plain CSS `inset-0` is correct there, same as with
        no keyboard at all.
      */
      const heightGap = layoutViewportHeight() - vv.height;
      /*
        🔴 NO FOCUSED FIELD ⇒ NO KEYBOARD ⇒ NO PIN (owner, 2026-10-08: "this
        large space keeps appearing when I enter chat, I have to exit and come
        back twice before it goes away" — a screenshot of the thread pinned
        short, the composer mid-screen, blank space and the bottom nav below).

        iOS can report a shrunken visual viewport that is NOT the keyboard —
        the keyboard just dismissed (the inbox's search field), PWA start-up,
        returning from another app — and does not always send the `resize`
        that would undo it, so the pin stuck. The keyboard can only be up
        while an editable element has focus; that is a certainty where the
        height gap is a guess, so it now gates the pin as well.
      */
      const editing = isEditing();
      if (heightGap < 80 || !editing) {
        if (!editing && stuck.on) {
          // hold the correction still under a finger; let go only once the viewport is really back at 0
          if (touching) return;
          if (vv.offsetTop > 1) {
            const next = pinToVisible();
            setPin((prev) => (prev && prev.top === next.top && prev.height === next.height ? prev : next));
            return;
          }
          stuck.on = false;
        }
        setPin(null);
        /*
          🔴 THE KEYBOARD CLOSED, THE PAGE STAYED SCROLLED (owner, 2026-10-28, a PWA screenshot: the chat header under
          the clock, white space under the composer). iOS scrolls the layout viewport up to keep the field above the
          keyboard and does not always scroll it back, so the fixed thread stays shifted up by that much. The thread
          covers the screen and the page under it never needs a scroll offset: put it back.
        */
        if (!editing && window.scrollY > 0) requestAnimationFrame(() => window.scrollTo(window.scrollX, 0));
        return;
      }
      stuck.on = false;
      const next: ViewportPin = {
        top: `${Math.round(vv.offsetTop)}px`,
        height: `${Math.round(vv.height)}px`,
        bottom: "auto",
      };
      // Only re-render when a value actually changed — `scroll` on the visual
      // viewport fires continuously during a keyboard animation and momentum
      // scrolling, and this sits above the whole thread.
      setPin((prev) =>
        prev && prev.top === next.top && prev.height === next.height ? prev : next,
      );
    };

    update();
    vv.addEventListener("resize", update);
    // iOS scrolls the visual viewport while the keyboard animates in and when
    // focus moves between fields — without tracking scroll too, the surface
    // would re-anchor once and then drift back off.
    vv.addEventListener("scroll", update);
    desktop.addEventListener("change", update);
    // Focus is the signal iOS never drops: a field losing focus means the
    // keyboard is going away (checked next frame, once activeElement settled).
    const onFocusChange = () => requestAnimationFrame(update);
    document.addEventListener("focusin", onFocusChange);
    document.addEventListener("focusout", onFocusChange);
    window.addEventListener("resize", update);
    // the leftover-offset check: on entry, once a keyboard has gone, on return to the app, and after a finger lifts
    const onFocusOut = () => settleSoon();
    const onTouchStart = () => {
      touching = true;
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length > 0) return;
      touching = false;
      if (stuck.on) timers.push(setTimeout(update, 350));
    };
    /*
      🔴 ANY PAGE SCROLL WHILE NOTHING IS TYPED (owner, 2026-11-05, a screenshot after "all the previous fixes": the
      header under the clock, no keyboard, opened from a story reply). The thread covers the whole screen, so the page
      under it never needs a scroll offset — yet the checks above only ran on entry, focus-out, resume and touch-end, and
      an offset that arrived any other way (a scrollIntoView reaching the document, iOS restoring an old position) stayed.
      Now the page scrolling at all, with no field focused and no finger down, runs the same settle. Event-driven only:
      nothing runs while the page is still.
    */
    const onWindowScroll = () => {
      if (window.scrollY !== 0 || vv.offsetTop > 1) requestAnimationFrame(settle);
    };
    window.addEventListener("scroll", onWindowScroll, { passive: true });
    // the visual viewport left offset with no keyboard (not only the page scroll) — the same settle, which pins to what is visible
    vv.addEventListener("scroll", onWindowScroll);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    settleSoon();
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener("scroll", onWindowScroll);
      vv.removeEventListener("scroll", onWindowScroll);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      desktop.removeEventListener("change", update);
      document.removeEventListener("focusin", onFocusChange);
      document.removeEventListener("focusout", onFocusChange);
      window.removeEventListener("resize", update);
    };
  }, []);

  return pin;
}
