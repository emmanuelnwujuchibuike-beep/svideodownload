"use client";

import { useEffect, useRef } from "react";

import { HERO_FADE_MS, HERO_PREPARE_MS, HERO_TURN_MS, heroOnScreen, heroTopColour, otherHero, paintThemeColour, rememberNext, setTopColour, showHero, tweenTopColour, type HeroKind } from "./hero-rotation";

/**
 * The hero of the landing and /downloads — two scenes that take turns, 10 s each:
 *   · the sound wave (owner, 2026-11-29, design/frenzsave-hero-wave.html → hero-wave.ts — it replaced the brick wall):
 *     a deep lilac night with silk ribbons, a glowing horizon and a grid floor;
 *   · the robot (owner, 2026-11-28, design/frenzsave-hero-robot.html → hero-robot.ts): a glossy robot beside
 *     "Save. / Discover." whose phone downloads a video.
 * A visitor who last saw one opens with the other next time (hero-rotation.ts) — saved the moment a hero is shown.
 *
 * First paint is only CSS: the hero's own ground (the wave's night sky, or the robot's lilac) and the words, already
 * laid out for the hero that opens — no script, nothing for LCP to wait on, and nothing moves when a scene arrives or a
 * turn changes: both word layouts share one box and the paste box never moves (globals.css .fz-hero-words). The scenes
 * (each its own small chunk, no library) are fetched with import() once the page has opened — the window `load` event,
 * then an idle moment — and fade in over a ground of their own colour ("without much notice"). A turn is a slow
 * cross-fade; only the hero on screen ever draws, the other rests. Off screen or in a background tab nothing turns and
 * nothing draws.
 *
 * Reduce Motion, Data Saver and low-memory devices: one still frame of this visit's hero, no turns. No GPU: no scene —
 * the CSS ground and the wave's words stay, and the next visit starts with the wave.
 */

/** Reduce Motion, Data Saver, or a low-memory device: one still frame, nothing moves. */
export function wantsStill(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
  return (
    !!nav.connection?.saveData ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    (typeof nav.deviceMemory === "number" && nav.deviceMemory < 2) ||
    (nav.hardwareConcurrency || 4) <= 2
  );
}

type Scene = { setDark(d: boolean): void; setActive(on: boolean): void; destroy(): void };

export function HeroFx() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const store = (() => {
      try {
        return window.localStorage;
      } catch {
        return null;
      }
    })();
    // this visit's hero is decided (the boot script) — the next visit's is saved right now, before anything else
    let cur: HeroKind = heroOnScreen(root);
    rememberNext(store, otherHero(cur));

    const still = wantsStill();
    const dark = () => root.classList.contains("dark");
    // the browser's status-bar strip takes this visit's hero colour (the page declares the wave's)
    paintThemeColour(document, cur, dark());
    const scenes: Partial<Record<HeroKind, Scene | null>> = {};
    const loading: Partial<Record<HeroKind, Promise<Scene | null>>> = {};
    let gone = false;
    let idle = 0;
    let timer = 0;
    let turn = 0;
    let prep = 0;
    let onScreen = true;
    let waiting = false;
    // the running walk of the top colour (bar, strip, theme-color) at a turn — see hero-rotation.ts tweenTopColour
    let stopTween: (() => void) | null = null;
    // no turns for a still hero; set for good when a scene cannot run here
    let stopped = still;

    const load = (k: HeroKind): Promise<Scene | null> => {
      if (k in scenes) return Promise.resolve(scenes[k] ?? null);
      loading[k] ??= (
        k === "wave"
          ? import("./hero-wave").then(({ mountWave }) =>
              gone
                ? null
                : mountWave(el, {
                    still,
                    active: cur === "wave",
                    lede: () => document.querySelector<HTMLElement>(".fz-hero-lede"),
                    onReady: () => el.classList.add("is-on"),
                  }),
            )
          : import("./hero-robot").then(({ mountRobot }) => {
              const host = document.querySelector<HTMLElement>(".fz-robot");
              if (gone || !host) return null;
              return mountRobot(host, {
                still,
                dark: dark(),
                active: cur === "robot",
                onReady: () => host.classList.add("is-on"),
                // a device that cannot keep the robot smooth: back to the wave, for good
                onTired: () => giveUp("robot"),
              });
            })
      )
        .catch(() => null)
        .then((s) => {
          scenes[k] = s;
          return s;
        });
      return loading[k]!;
    };

    /** A scene that cannot run here: the wave's words and sky stay, no more turns, and the next visit opens with the wave. */
    const giveUp = (k: HeroKind) => {
      window.clearTimeout(turn);
      window.clearTimeout(prep);
      turn = prep = 0;
      scenes[k]?.destroy();
      scenes[k] = null;
      if (cur === "robot") {
        cur = "wave";
        showHero(root, store, "wave");
        stopTween?.();
        setTopColour(root, document, heroTopColour("wave", dark()));
        void load("wave").then((s) => s?.setActive(true));
      }
      rememberNext(store, "wave");
      stopped = true;
    };

    const schedule = () => {
      if (stopped || gone) return;
      window.clearTimeout(turn);
      window.clearTimeout(prep);
      // the next scene is fetched and given its first frame ahead of its turn, resting — only while someone is looking
      prep = window.setTimeout(() => {
        if (onScreen && !document.hidden) void load(otherHero(cur));
      }, HERO_TURN_MS - HERO_PREPARE_MS);
      turn = window.setTimeout(swap, HERO_TURN_MS);
    };
    const swap = () => {
      turn = 0;
      if (stopped || gone) return;
      // nobody is looking: the turn waits for them
      if (!onScreen || document.hidden) {
        waiting = true;
        return;
      }
      const next = otherHero(cur);
      void load(next).then((s) => {
        if (gone || stopped) return;
        if (!s) return giveUp(next);
        scenes[cur]?.setActive(false);
        s.setActive(true);
        const was = cur;
        cur = next;
        showHero(root, store, next);
        // the top colour walks with the scenes' fade, frame by frame — the strip and the bar change WITH the hero
        stopTween?.();
        stopTween = tweenTopColour(root, document, heroTopColour(was, dark()), heroTopColour(next, dark()), HERO_FADE_MS);
        schedule();
      });
    };
    /*
      🔴 NOTHING RUNS WHEN NOBODY IS LOOKING (owner, 2026-11-28: "nothing must run when user is not in the page"): a
      background tab or a hero scrolled away clears the turn's timers outright — no timer, no frame, no download — and
      the turn starts afresh when they are back. (The scenes stop drawing on their own in the same moments.)
    */
    const pause = () => {
      if (!turn && !prep) return;
      window.clearTimeout(turn);
      window.clearTimeout(prep);
      turn = prep = 0;
      waiting = true;
    };
    const resume = () => {
      if (!onScreen || document.hidden) return pause();
      if (!waiting) return;
      waiting = false;
      schedule();
    };

    const turnOn = () => {
      void load(cur).then((s) => {
        if (gone) return;
        if (!s) return giveUp(cur);
        schedule();
      });
    };
    const start = () => {
      const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (ric) idle = ric(turnOn, { timeout: 1500 });
      else timer = window.setTimeout(turnOn, 300);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });

    const io = new IntersectionObserver(([e]) => {
      onScreen = !!e?.isIntersecting;
      resume();
    });
    io.observe(el);
    const onVis = () => resume();
    document.addEventListener("visibilitychange", onVis);

    // the theme switch repaints both scenes in the other palette
    const mo = new MutationObserver(() => {
      for (const s of Object.values(scenes)) s?.setDark(dark());
      stopTween?.();
      setTopColour(root, document, heroTopColour(cur, dark()));
    });
    mo.observe(root, { attributes: true, attributeFilter: ["class"] });

    return () => {
      gone = true;
      window.removeEventListener("load", start);
      const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (idle && cic) cic(idle);
      window.clearTimeout(timer);
      window.clearTimeout(turn);
      window.clearTimeout(prep);
      stopTween?.();
      // the page's own top colour belongs to this hero — gone with it
      root.style.removeProperty("--fz-top");
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      mo.disconnect();
      for (const s of Object.values(scenes)) s?.destroy();
    };
  }, []);

  return (
    <div ref={ref} className="fz-fx" aria-hidden="true">
      {/* the robot's lilac ground and its three soft lights (shown while the robot has the turn) */}
      <i className="fz-fx__robo">
        <b />
        <b />
        <b />
      </i>
    </div>
  );
}
